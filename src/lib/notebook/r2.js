// Post files in Cloudflare R2 (S3-compatible), in a bucket of PomoDRIVE's own.
// Server only. Off until the four env vars are set; until then files stay in
// MongoDB chunks as before, so nothing breaks before R2 is set up.
//
//   POMODRIVE_R2_ACCOUNT_ID, POMODRIVE_R2_ACCESS_KEY_ID,
//   POMODRIVE_R2_SECRET_ACCESS_KEY, POMODRIVE_R2_BUCKET (default "pomodrive-files")
//
// Keys are posts/<userId>/<uuid>. Every function takes an optional `deps`
// ({ client, bucket }) so the tests can pass a fake S3 client.

import crypto from "crypto";
import { S3Client, GetObjectCommand, DeleteObjectsCommand, HeadObjectCommand, PutObjectCommand } from "@aws-sdk/client-s3";
import { Upload } from "@aws-sdk/lib-storage";

/** The R2 settings from the environment, or null when R2 is not configured. */
export function r2Config(env = process.env) {
  const accountId = env.POMODRIVE_R2_ACCOUNT_ID;
  const accessKeyId = env.POMODRIVE_R2_ACCESS_KEY_ID;
  const secretAccessKey = env.POMODRIVE_R2_SECRET_ACCESS_KEY;
  if (!accountId || !accessKeyId || !secretAccessKey) return null;
  return { accountId, accessKeyId, secretAccessKey, bucket: env.POMODRIVE_R2_BUCKET || "pomodrive-files" };
}

export const r2Enabled = (env = process.env) => !!r2Config(env);

let cached = null;
/** `{ client, bucket }` for the configured bucket (one client per process). */
export function r2(deps) {
  if (deps?.client) return { client: deps.client, bucket: deps.bucket || "test-bucket" };
  const config = r2Config();
  if (!config) throw new Error("R2 is not configured (POMODRIVE_R2_* env vars).");
  if (!cached || cached.bucket !== config.bucket) {
    cached = {
      bucket: config.bucket,
      client: new S3Client({
        region: "auto",
        endpoint: `https://${config.accountId}.r2.cloudflarestorage.com`,
        credentials: { accessKeyId: config.accessKeyId, secretAccessKey: config.secretAccessKey },
      }),
    };
  }
  return cached;
}

/** A new object key for one of this user's post files. */
export function objectKey(userId, id = crypto.randomUUID()) {
  return `posts/${String(userId).replace(/[^\w-]/g, "_")}/${id}`;
}

/** The S3 Range header for an inclusive byte span. */
export const rangeHeader = ({ start, end }) => `bytes=${start}-${end}`;

/**
 * Uploads a readable (Node stream, Buffer or async iterable of Buffers) as one
 * object; lib-storage splits it into multipart parts, so a 100 MB video never
 * sits in memory whole. Returns the object's size as R2 reports it.
 */
export async function putObject(key, body, contentType, deps) {
  const { client, bucket } = r2(deps);
  const params = { Bucket: bucket, Key: key, Body: body, ContentType: contentType };
  // A Buffer is sent in one request; a stream goes through multipart upload.
  if (Buffer.isBuffer(body)) await client.send(new PutObjectCommand(params));
  else await new Upload({ client, params, queueSize: 2, partSize: 8 * 1024 * 1024 }).done();
  return objectSize(key, deps);
}

/** The stored size of an object, or -1 when it is missing. */
export async function objectSize(key, deps) {
  const { client, bucket } = r2(deps);
  try {
    const head = await client.send(new HeadObjectCommand({ Bucket: bucket, Key: key }));
    return Number(head.ContentLength ?? -1);
  } catch {
    return -1;
  }
}

/**
 * A web stream of bytes [start, end] of an object. Returned at once (the
 * request starts on the first read), so callers can hand it to a Response as
 * they do the chunk stream.
 */
export function objectStream(key, span, deps) {
  let reader = null;
  return new ReadableStream({
    async pull(controller) {
      try {
        if (!reader) {
          const { client, bucket } = r2(deps);
          const out = await client.send(new GetObjectCommand({ Bucket: bucket, Key: key, Range: rangeHeader(span) }));
          const body = out.Body;
          const web = typeof body?.transformToWebStream === "function" ? body.transformToWebStream() : body;
          reader = web.getReader();
        }
        const { done, value } = await reader.read();
        if (done) controller.close();
        else controller.enqueue(value);
      } catch (error) {
        controller.error(error);
      }
    },
    cancel() {
      reader?.cancel().catch(() => {});
    },
  });
}

/** Deletes objects (best effort: a failure is logged, never thrown). */
export async function deleteObjects(keys, deps) {
  const list = [...new Set(keys.filter(Boolean))];
  if (!list.length) return;
  try {
    const { client, bucket } = r2(deps);
    for (let i = 0; i < list.length; i += 1000) {
      await client.send(new DeleteObjectsCommand({ Bucket: bucket, Delete: { Objects: list.slice(i, i + 1000).map((Key) => ({ Key })), Quiet: true } }));
    }
  } catch (error) {
    console.warn("[posts] could not delete R2 objects:", error?.message || error);
  }
}

/**
 * The stream for a stored file: from R2 when the record says so, otherwise
 * `dbStream()` (the MongoDB chunks). Where a file lives is the record's
 * `storage`, never the env: a file moved to R2 stays readable from R2 even
 * if the env changes, and DB files keep working once R2 is turned on.
 */
export function streamFor(file, span, { dbStream, deps } = {}) {
  if (file?.storage === "r2") {
    if (!file.key) throw new Error(`file ${file._id} is marked r2 but has no key`);
    return objectStream(file.key, span, deps);
  }
  return dbStream(file, span);
}
