import test from "node:test";
import assert from "node:assert/strict";
import { MAX_POST_FILES, fieldsForFiles, planShare, postFileIds, postFiles } from "../src/lib/notebook/postFiles.js";
import { sharedLinkPost } from "../src/lib/notebook/share.js";
import { fileIndexOf, postItem } from "../src/lib/integrations/studioItems.js";
import { deleteObjects, objectKey, objectSize, objectStream, putObject, r2Config, r2Enabled, rangeHeader, streamFor } from "../src/lib/notebook/r2.js";

const oid = (n) => n.toString(16).padStart(24, "0");
const img = (name) => ({ name, type: "image/png" });

/* ── one share → one post ─────────────────────────────── */

test("a link with screenshots becomes one post: the link as source, every image as a file", () => {
  const link = sharedLinkPost({ texts: ["Look at this https://www.instagram.com/reel/abc/"] });
  const plan = planShare({ link, media: [img("a.png"), img("b.png"), img("c.png")] });
  assert.equal(plan.media.length, 3);
  assert.equal(plan.fields.sourceUrl, "https://www.instagram.com/reel/abc/");
  assert.equal(plan.fields.platform, "instagram");
  assert.equal(plan.skipped, 0);
});

test("several images without a link are still one post; more than the limit are skipped", () => {
  const media = Array.from({ length: MAX_POST_FILES + 3 }, (_, i) => img(`${i}.png`));
  const plan = planShare({ link: null, media, title: "Screens" });
  assert.equal(plan.media.length, MAX_POST_FILES);
  assert.equal(plan.skipped, 3);
  assert.equal(plan.fields.title, "Screens");
  assert.equal(plan.fields.sourceUrl, undefined);
});

test("a link alone stays a link post (no files); nothing at all is nothing to save", () => {
  const link = sharedLinkPost({ url: "https://www.tiktok.com/@a/video/1" });
  const plan = planShare({ link, media: [] });
  assert.equal(plan.media.length, 0);
  assert.equal(plan.fields.platform, "tiktok");
  assert.equal(planShare({ link: null, media: [] }), null);
});

/* ── files[] and older single-file posts ──────────────── */

test("an older post with only file/thumb reads as one file", () => {
  const old = { file: oid(1), thumb: oid(2), kind: "video", width: 720, height: 1280, duration: 12 };
  assert.deepEqual(postFiles(old), [{ file: oid(1), thumb: oid(2), kind: "video", width: 720, height: 1280, duration: 12 }]);
  assert.deepEqual(postFiles({ kind: "link", sourceUrl: "https://x.com/a/status/1" }), []);
  assert.deepEqual(postFileIds(old).sort(), [oid(1), oid(2)]);
});

test("files[] wins over the mirror, and every id is referenced", () => {
  const post = { file: oid(1), thumb: oid(2), kind: "image", files: [{ file: oid(1), thumb: oid(2), kind: "image" }, { file: oid(3), thumb: null, kind: "video", duration: 5 }] };
  assert.equal(postFiles(post).length, 2);
  assert.equal(postFiles(post)[1].kind, "video");
  assert.deepEqual(postFileIds(post).sort(), [oid(1), oid(2), oid(3)]);
});

test("fieldsForFiles mirrors the first file and turns into a link post when none is left", () => {
  const files = [{ file: oid(5), thumb: oid(6), kind: "image", width: 10, height: 20, duration: 0 }, { file: oid(7), thumb: null, kind: "video", width: 1, height: 1, duration: 3 }];
  const f = fieldsForFiles(files);
  assert.equal(f.file, oid(5));
  assert.equal(f.thumb, oid(6));
  assert.equal(f.kind, "image");
  assert.equal(f.width, 10);
  const none = fieldsForFiles([]);
  assert.equal(none.kind, "link");
  assert.equal(none.file, null);
});

/* ── Studio API: files and index ──────────────────────── */

test("Studio's post item lists every file with its index and media", () => {
  const post = {
    _id: oid(9), createdAt: new Date("2026-11-01"), kind: "image", platform: "instagram", sourceUrl: "https://www.instagram.com/p/x/",
    files: [{ file: oid(1), kind: "image", width: 1080, height: 1350 }, { file: oid(2), kind: "video", width: 720, height: 1280, duration: 9 }],
  };
  const item = postItem(post, "https://p/thumb");
  assert.deepEqual(item.files, [
    { index: 0, media: "image", width: 1080, height: 1350, duration: 0 },
    { index: 1, media: "video", width: 720, height: 1280, duration: 9 },
  ]);
  assert.equal(item.thumbUrl, "https://p/thumb");
  // An older single-file post still gives one entry; a link post none.
  assert.equal(postItem({ _id: oid(3), createdAt: new Date(), kind: "video", file: oid(4), duration: 4 }).files.length, 1);
  assert.deepEqual(postItem({ _id: oid(5), createdAt: new Date(), kind: "link", sourceUrl: "https://x.com" }).files, []);
});

test("index defaults to 0 and refuses anything but a small whole number", () => {
  assert.equal(fileIndexOf(null), 0);
  assert.equal(fileIndexOf(""), 0);
  assert.equal(fileIndexOf("3"), 3);
  assert.equal(fileIndexOf("-1"), null);
  assert.equal(fileIndexOf("1.5"), null);
  assert.equal(fileIndexOf("abc"), null);
});

/* ── R2 / database storage ────────────────────────────── */

function fakeS3(objects = new Map()) {
  const calls = [];
  const client = {
    calls,
    config: {},
    async send(command) {
      const name = command.constructor.name, input = command.input;
      calls.push({ name, input });
      if (name === "PutObjectCommand") {
        const body = input.Body;
        let buf;
        if (Buffer.isBuffer(body) || body instanceof Uint8Array) buf = Buffer.from(body);
        else { const parts = []; for await (const c of body) parts.push(Buffer.from(c)); buf = Buffer.concat(parts); }
        objects.set(input.Key, buf);
        return { ETag: '"x"' };
      }
      if (name === "HeadObjectCommand") {
        if (!objects.has(input.Key)) throw Object.assign(new Error("NotFound"), { name: "NotFound" });
        return { ContentLength: objects.get(input.Key).length };
      }
      if (name === "GetObjectCommand") {
        const [, a, b] = /bytes=(\d+)-(\d+)/.exec(input.Range);
        const slice = objects.get(input.Key).subarray(Number(a), Number(b) + 1);
        return { Body: { transformToWebStream: () => new ReadableStream({ start(c) { c.enqueue(new Uint8Array(slice)); c.close(); } }) } };
      }
      if (name === "DeleteObjectsCommand") {
        for (const o of input.Delete.Objects) objects.delete(o.Key);
        return {};
      }
      throw new Error(`unexpected ${name}`);
    },
  };
  return { client, objects };
}

async function readAll(stream) {
  const parts = [];
  for await (const c of stream) parts.push(Buffer.from(c));
  return Buffer.concat(parts);
}

test("R2 is off until its env is set; the bucket defaults to pomodrive-files", () => {
  assert.equal(r2Config({}), null);
  assert.equal(r2Enabled({ POMODRIVE_R2_ACCOUNT_ID: "a" }), false);
  const c = r2Config({ POMODRIVE_R2_ACCOUNT_ID: "a", POMODRIVE_R2_ACCESS_KEY_ID: "k", POMODRIVE_R2_SECRET_ACCESS_KEY: "s" });
  assert.equal(c.bucket, "pomodrive-files");
  assert.match(objectKey("user 1", "u-u-i-d"), /^posts\/user_1\/u-u-i-d$/);
  assert.equal(rangeHeader({ start: 5, end: 9 }), "bytes=5-9");
});

test("putObject stores the bytes and reports R2's size; ranges stream back; delete removes", async () => {
  const { client, objects } = fakeS3();
  const deps = { client, bucket: "b" };
  const size = await putObject("posts/u/1", Buffer.from("hello world"), "image/png", deps);
  assert.equal(size, 11);
  assert.equal((await readAll(objectStream("posts/u/1", { start: 6, end: 10 }, deps))).toString(), "world");
  assert.equal(await objectSize("posts/u/missing", deps), -1);
  await deleteObjects(["posts/u/1", "posts/u/1", ""], deps);
  assert.equal(objects.size, 0);
  assert.equal(client.calls.filter((c) => c.name === "DeleteObjectsCommand")[0].input.Delete.Objects.length, 1, "duplicates and blanks dropped");
});

test("where a file streams from is decided by its record: r2 → bucket, otherwise the database chunks", async () => {
  const { client, objects } = fakeS3(new Map([["posts/u/9", Buffer.from("from-r2")]]));
  let dbCalls = 0;
  const dbStream = () => { dbCalls += 1; return new ReadableStream({ start(c) { c.enqueue(new TextEncoder().encode("from-db")); c.close(); } }); };
  const r2File = { _id: oid(1), storage: "r2", key: "posts/u/9", size: 7 };
  assert.equal((await readAll(streamFor(r2File, { start: 0, end: 6 }, { dbStream, deps: { client } }))).toString(), "from-r2");
  assert.equal(dbCalls, 0);
  assert.equal((await readAll(streamFor({ _id: oid(2), storage: "db" }, { start: 0, end: 6 }, { dbStream, deps: { client } }))).toString(), "from-db");
  assert.equal((await readAll(streamFor({ _id: oid(3) }, { start: 0, end: 6 }, { dbStream }))).toString(), "from-db", "older records without storage are DB files");
  assert.throws(() => streamFor({ _id: oid(4), storage: "r2" }, { start: 0, end: 1 }, { dbStream }), /no key/);
  assert.equal(objects.size, 1);
});
