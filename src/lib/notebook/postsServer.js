// Server-side helpers for saved posts: the storage limits, the chunked file
// store (NotebookPostFile + NotebookPostChunk), signed media URLs and the
// byte-range streaming behind them. Server only: imports the models and
// signs with JWT_SECRET.

import crypto from "crypto";
import { z } from "zod";
import NotebookPost from "@/models/NotebookPost";
import NotebookPostFile from "@/models/NotebookPostFile";
import NotebookPostChunk from "@/models/NotebookPostChunk";
import { apiError, objectId } from "@/lib/notebook/server";
import { Readable } from "stream";
import { UPLOAD_CHUNK_SIZE, mediaKindOf } from "@/lib/notebook/posts";
import { postFiles, postFileIds } from "@/lib/notebook/postFiles";
import { r2Enabled, objectKey, putObject, deleteObjects, streamFor } from "@/lib/notebook/r2";

const MB = 1024 * 1024;

function envMb(name, fallback) {
  const value = Number(process.env[name]);
  return Number.isFinite(value) && value > 0 ? value * MB : fallback * MB;
}

/** Per-file and per-user limits, in bytes. Env: NOTEBOOK_POST_MAX_MB, NOTEBOOK_POSTS_QUOTA_MB. */
export function storageLimits() {
  return {
    maxFile: envMb("NOTEBOOK_POST_MAX_MB", 100),
    quota: envMb("NOTEBOOK_POSTS_QUOTA_MB", 2048),
    chunkSize: UPLOAD_CHUNK_SIZE,
  };
}

/**
 * Bytes this user has stored or is in the middle of storing. Uploads in
 * flight count: they have already reserved their size, so starting twenty
 * at once cannot slip past the quota by each reading the same total.
 */
export async function storageUsed(userId) {
  const [row] = await NotebookPostFile.aggregate([
    { $match: { user: userId } },
    { $group: { _id: null, used: { $sum: "$size" } } },
  ]);
  return row?.used || 0;
}

/* ── signed URLs ───────────────────────────────────────── */

// A URL stays identical for a day so browsers can cache the media, and keeps
// working for another day, so a page opened just before the switch does not
// break. Short, because the link itself is the credential.
const SIGN_WINDOW_S = 24 * 3600;

function mediaSignature(userId, fileId, exp) {
  return crypto
    .createHmac("sha256", process.env.JWT_SECRET || "")
    .update(`notebook-media:${userId}:${fileId}:${exp}`)
    .digest("base64url");
}

/**
 * Relative URL that streams a file without a session header, which `<img>`
 * and `<video>` cannot send. The owner is part of what is signed, so a link
 * that leaks cannot be replayed against anyone else's file, and the route
 * re-checks ownership after loading it.
 */
export function mediaUrl(userId, fileId) {
  if (!fileId) return null;
  const id = String(fileId);
  const user = String(userId);
  const exp = (Math.floor(Date.now() / 1000 / SIGN_WINDOW_S) + 2) * SIGN_WINDOW_S;
  return `/api/notebook/posts/file?id=${id}&u=${encodeURIComponent(user)}&exp=${exp}&sig=${mediaSignature(user, id, exp)}`;
}

export function verifyMediaUrl(userId, fileId, exp, sig) {
  if (!process.env.JWT_SECRET) return false;
  const expiry = Number(exp);
  if (!Number.isFinite(expiry) || expiry * 1000 < Date.now()) return false;
  const expected = Buffer.from(mediaSignature(String(userId), String(fileId), expiry));
  const given = Buffer.from(String(sig || ""));
  return expected.length === given.length && crypto.timingSafeEqual(expected, given);
}

/* ── DTO ───────────────────────────────────────────────── */

export function postDto(post, files = new Map()) {
  const file = post.file ? files.get(String(post.file)) : null;
  const owner = String(post.user);
  return {
    id: String(post._id),
    title: post.title || "",
    note: post.note || "",
    platform: post.platform || "other",
    sourceUrl: post.sourceUrl || "",
    kind: post.kind,
    playlists: (post.playlists || []).map(String),
    url: post.file ? mediaUrl(owner, post.file) : null,
    thumbUrl: post.thumb ? mediaUrl(owner, post.thumb) : null,
    // Every file of the post (screenshots), files[0] being the one above.
    files: postFiles(post).map((f, index) => {
      const stored = files.get(f.file);
      return {
        index,
        kind: f.kind,
        url: mediaUrl(owner, f.file),
        thumbUrl: f.thumb ? mediaUrl(owner, f.thumb) : null,
        mime: stored?.mime || "",
        size: stored?.size || 0,
        width: f.width,
        height: f.height,
        duration: f.duration,
      };
    }),
    mime: file?.mime || "",
    size: file?.size || 0,
    fileName: file?.name || "",
    width: post.width || 0,
    height: post.height || 0,
    duration: post.duration || 0,
    tags: post.tags || [],
    pinned: !!post.pinned,
    createdAt: post.createdAt,
    updatedAt: post.updatedAt,
  };
}

/** The files a list of posts refers to, keyed by id. */
export async function filesOf(posts) {
  const ids = posts.flatMap((p) => postFiles(p).map((f) => f.file));
  if (!ids.length) return new Map();
  const files = await NotebookPostFile.find({ _id: { $in: ids } }).select("mime size name");
  return new Map(files.map((f) => [String(f._id), f]));
}

/* ── files ─────────────────────────────────────────────── */

export async function deleteFiles(ids) {
  const list = ids.filter(Boolean);
  if (!list.length) return;
  const inR2 = await NotebookPostFile.find({ _id: { $in: list }, storage: "r2" }).select("key").lean();
  await deleteObjects(inR2.map((f) => f.key));
  // The file record goes first, so a chunk request still in flight fails to
  // find it; then the chunks, twice, in case one landed in between.
  await NotebookPostFile.deleteMany({ _id: { $in: list } });
  await NotebookPostChunk.deleteMany({ file: { $in: list } });
  await NotebookPostChunk.deleteMany({ file: { $in: list } });
}

/**
 * Removes this user's uploads that never became a post: unfinished ones and
 * finished ones nothing refers to, both older than a day. Called before a
 * new upload starts, so an abandoned drag-and-drop cannot eat the quota.
 */
export async function sweepOrphanFiles(userId) {
  const cutoff = new Date(Date.now() - 24 * 3600 * 1000);
  const stale = await NotebookPostFile.find({ user: userId, createdAt: { $lt: cutoff } }).select("_id complete");
  if (!stale.length) return;
  const referenced = new Set();
  const posts = await NotebookPost.find({ user: userId }).select("file thumb files kind width height duration");
  for (const p of posts) for (const id of postFileIds(p)) referenced.add(id);
  await deleteFiles(stale.filter((f) => !referenced.has(String(f._id))).map((f) => f._id));
}

/** A finished upload of this user that no post uses yet, or throws. */
export async function claimFile(userId, fileId, { kinds = ["image", "video"] } = {}) {
  if (!fileId) return null;
  const file = await NotebookPostFile.findOne({ _id: fileId, user: userId });
  if (!file) throw apiError(400, "Upload not found");
  if (!file.complete) throw apiError(400, "The upload has not finished");
  const kind = mediaKindOf(file.mime);
  if (!kinds.includes(kind)) throw apiError(400, "That file type is not supported");
  if (await fileInUse(userId, file._id)) throw apiError(400, "That upload already belongs to a post");
  return file;
}

/** True when any post of this user refers to the file (as media, thumbnail or one of its files). */
export async function fileInUse(userId, fileId) {
  return !!(await NotebookPost.exists({
    user: userId,
    $or: [{ file: fileId }, { thumb: fileId }, { "files.file": fileId }, { "files.thumb": fileId }],
  }));
}

/* ── R2 ────────────────────────────────────────────────── */

/** The chunks of a DB-stored file, in order, as Buffers. */
async function* chunksOf(file) {
  for (let n = 0; n < file.chunkCount; n += 1) {
    const chunk = await NotebookPostChunk.findOne({ file: file._id, n }).select("data").lean();
    if (!chunk) throw new Error(`chunk ${n} of file ${file._id} is missing`);
    yield chunkBytes(chunk.data);
  }
}

/**
 * Moves a complete DB-stored file to R2: uploads its chunks, checks the size
 * R2 reports, switches the record, then drops the chunks. Any failure leaves
 * the file in the database, where it keeps working. → true when moved.
 */
export async function moveFileToR2(file, deps) {
  if (!file?.complete || file.storage === "r2") return false;
  const key = objectKey(file.user);
  const size = await putObject(key, Readable.from(chunksOf(file)), file.mime, deps);
  if (size !== file.size) {
    await deleteObjects([key], deps);
    throw new Error(`R2 has ${size} bytes for file ${file._id}, expected ${file.size}`);
  }
  const switched = await NotebookPostFile.updateOne({ _id: file._id, storage: { $ne: "r2" } }, { $set: { storage: "r2", key } });
  if (!switched.modifiedCount) {
    await deleteObjects([key], deps);
    return false;
  }
  await NotebookPostChunk.deleteMany({ file: file._id });
  return true;
}

/** After an upload completes: to R2 when it is configured (never fails the upload). */
export async function storeCompletedFile(file) {
  if (!r2Enabled()) return;
  try {
    await moveFileToR2(file);
  } catch (error) {
    console.warn("[posts] kept in the database, R2 failed:", error?.message || error);
  }
}

// One file of a new post: a finished upload, its thumbnail and its size.
export const fileEntry = z.object({
  fileId: objectId,
  thumbId: objectId.nullable().optional(),
  width: z.number().int().min(0).max(100000).optional(),
  height: z.number().int().min(0).max(100000).optional(),
  duration: z.number().min(0).max(24 * 3600).optional(),
});

/** Claims a list of finished uploads for a post → its `files` entries. */
export async function claimEntries(userId, entries) {
  const files = [];
  for (const e of entries) {
    const file = await claimFile(userId, e.fileId);
    const thumb = e.thumbId && e.thumbId !== e.fileId ? await claimFile(userId, e.thumbId, { kinds: ["image"] }) : null;
    files.push({ file: file._id, thumb: thumb ? thumb._id : null, kind: mediaKindOf(file.mime), width: e.width || 0, height: e.height || 0, duration: Math.round(e.duration || 0) });
  }
  return files;
}

/* ── streaming ─────────────────────────────────────────── */

/** Node Buffer from whatever the driver hands back for a Buffer field. */
export function chunkBytes(value) {
  if (!value) return Buffer.alloc(0);
  if (Buffer.isBuffer(value)) return value;
  if (value instanceof Uint8Array) return Buffer.from(value.buffer, value.byteOffset, value.byteLength);
  if (value.buffer) return chunkBytes(value.buffer);
  if (typeof value.value === "function") return Buffer.from(value.value(true));
  return Buffer.from(value);
}

/**
 * Parses a Range header into an inclusive byte span, or null for the whole
 * file. Throws a 416 for a range the file cannot satisfy.
 */
export function byteRange(header, size) {
  const match = /^bytes=(\d*)-(\d*)$/.exec(String(header || "").trim());
  if (!match) return null;
  const [, startText, endText] = match;
  let start;
  let end;
  if (startText === "" && endText === "") return null;
  if (startText === "") {
    // "bytes=-500": the last 500 bytes.
    const suffix = Number(endText);
    start = Math.max(0, size - suffix);
    end = size - 1;
  } else {
    start = Number(startText);
    end = endText === "" ? size - 1 : Math.min(Number(endText), size - 1);
  }
  if (!Number.isFinite(start) || !Number.isFinite(end) || start > end || start >= size) {
    throw apiError(416, "Range not satisfiable");
  }
  return { start, end };
}

/** A web stream of bytes [start, end] of a file, read chunk by chunk. */
export function fileStream(file, span, deps) {
  return streamFor(file, span, { dbStream: chunkStream, deps });
}

/** The bytes [start, end] of a DB-stored file, read chunk by chunk. */
function chunkStream(file, { start, end }) {
  const { chunkSize } = file;
  const last = Math.floor(end / chunkSize);
  let n = Math.floor(start / chunkSize);
  return new ReadableStream({
    async pull(controller) {
      if (n > last) {
        controller.close();
        return;
      }
      const chunk = await NotebookPostChunk.findOne({ file: file._id, n }).select("data").lean();
      if (!chunk) {
        controller.error(new Error(`chunk ${n} of file ${file._id} is missing`));
        return;
      }
      const bytes = chunkBytes(chunk.data);
      const offset = n * chunkSize;
      const from = Math.max(0, start - offset);
      const to = Math.min(bytes.length, end - offset + 1);
      controller.enqueue(new Uint8Array(bytes.buffer, bytes.byteOffset + from, Math.max(0, to - from)));
      n += 1;
    },
  });
}
