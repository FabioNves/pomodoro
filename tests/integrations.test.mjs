import test from "node:test";
import assert from "node:assert/strict";
import { bearerKey, generateKey, hashKey, isKeyShape, keyPrefix, shouldTouch } from "../src/lib/integrations/keys.js";
import { afterCursorFilter, bookmarkItem, comesBefore, decodeCursor, encodeCursor, mergePage, postIdOf, postItem } from "../src/lib/integrations/studioItems.js";
import { firstUrl, sharedLinkPost } from "../src/lib/notebook/share.js";

const oid = (n) => n.toString(16).padStart(24, "0");

test("keys are pd_ + 40 url-safe characters, unique, and only their hash is compared", () => {
  const a = generateKey(), b = generateKey();
  assert.match(a, /^pd_[A-Za-z0-9_-]{40}$/);
  assert.notEqual(a, b);
  assert.ok(isKeyShape(a));
  assert.equal(hashKey(a), hashKey(a));
  assert.notEqual(hashKey(a), hashKey(b));
  assert.match(hashKey(a), /^[0-9a-f]{64}$/);
  assert.equal(keyPrefix(a), a.slice(0, 10));
});

test("the bearer header must hold a well-formed key", () => {
  const key = generateKey();
  assert.equal(bearerKey(`Bearer ${key}`), key);
  assert.equal(bearerKey(`bearer ${key} `), key);
  assert.equal(bearerKey(key), null);
  assert.equal(bearerKey("Bearer eyJhbGciOi.session.jwt"), null);
  assert.equal(bearerKey(`Bearer ${key}x`), null);
  assert.equal(bearerKey(null), null);
});

test("lastUsedAt is written at most once a minute", () => {
  const now = Date.parse("2026-11-28T12:00:00Z");
  assert.ok(shouldTouch(null, now));
  assert.ok(!shouldTouch(new Date(now - 30_000), now));
  assert.ok(shouldTouch(new Date(now - 61_000), now));
});

test("a post maps to the Studio item contract", () => {
  const post = { _id: oid(1), platform: "tiktok", sourceUrl: "https://tiktok.com/@a/video/1", title: "Hook", note: "Great opener", kind: "video", width: 1080, height: 1920, duration: 14.5, tags: ["reels"], createdAt: new Date("2026-11-20T10:00:00Z") };
  assert.deepEqual(postItem(post, "https://x/thumb"), {
    id: `post:${oid(1)}`, kind: "post", platform: "tiktok", url: "https://tiktok.com/@a/video/1", title: "Hook", caption: "Great opener", author: "",
    media: "video", thumbUrl: "https://x/thumb", width: 1080, height: 1920, duration: 14.5, tags: ["reels"], savedAt: "2026-11-20T10:00:00.000Z", folder: "", files: [],
  });
  assert.equal(postItem({ ...post, kind: "link", platform: undefined, sourceUrl: undefined }).media, "link");
  assert.equal(postItem({ ...post, platform: undefined }).platform, "other");
});

test("a bookmark maps to the contract: instagram, reel → video, savedAt else createdAt, folder name", () => {
  const b = { _id: oid(2), kind: "reel", url: "https://www.instagram.com/reel/ABC/", caption: "cap", ownerName: "Ana", ownerUsername: "ana.design", savedAt: null, createdAt: new Date("2026-11-01T00:00:00Z") };
  const item = bookmarkItem(b, "Design");
  assert.equal(item.id, `bookmark:${oid(2)}`);
  assert.equal(item.platform, "instagram");
  assert.equal(item.media, "video");
  assert.equal(item.author, "ana.design");
  assert.equal(item.thumbUrl, null);
  assert.equal(item.savedAt, "2026-11-01T00:00:00.000Z");
  assert.equal(item.folder, "Design");
  assert.equal(bookmarkItem({ ...b, kind: "post", savedAt: new Date("2026-11-05T00:00:00Z") }).media, "image");
  assert.equal(bookmarkItem({ ...b, kind: "post", savedAt: new Date("2026-11-05T00:00:00Z") }).savedAt, "2026-11-05T00:00:00.000Z");
});

test("posts and bookmarks merge newest first, and the cursor pages through without gaps or repeats", () => {
  const day = (d) => new Date(Date.UTC(2026, 10, d));
  const posts = [5, 3, 3, 1].map((d, n) => postItem({ _id: oid(100 - n), kind: "link", createdAt: day(d) }));
  const bookmarks = [4, 3, 2].map((d, n) => bookmarkItem({ _id: oid(50 - n), kind: "post", savedAt: day(d) }));
  const all = [];
  let cursor = null;
  for (let guard = 0; guard < 10; guard++) {
    const at = decodeCursor(cursor);
    const after = (item) => !at || comesBefore(at, { kind: item.kind, date: new Date(item.savedAt), id: item.id.split(":")[1] });
    const page = mergePage(posts.filter(after).slice(0, 3), bookmarks.filter(after).slice(0, 3), 2);
    all.push(...page.items);
    cursor = page.nextCursor;
    if (!cursor) break;
  }
  assert.equal(all.length, 7);
  assert.equal(new Set(all.map((i) => i.id)).size, 7, "no repeats");
  const dates = all.map((i) => i.savedAt);
  assert.deepEqual([...dates].sort().reverse(), dates, "newest first");
  // Same day (the 3rd): posts before bookmarks, then higher id first.
  assert.deepEqual(all.filter((i) => i.savedAt.startsWith("2026-11-03")).map((i) => i.kind), ["post", "post", "bookmark"]);
});

test("cursors round-trip and bad ones are refused", () => {
  const item = postItem({ _id: oid(7), kind: "link", createdAt: new Date("2026-11-02T00:00:00Z") });
  const c = decodeCursor(encodeCursor(item));
  assert.equal(c.kind, "post"); assert.equal(c.id, oid(7)); assert.equal(c.date.toISOString(), "2026-11-02T00:00:00.000Z");
  assert.equal(decodeCursor("not-base64-json"), null);
  assert.equal(decodeCursor(Buffer.from(JSON.stringify({ t: "x", k: "post", i: oid(1) })).toString("base64url")), null);
  assert.equal(decodeCursor(Buffer.from(JSON.stringify({ t: "2026-11-02", k: "nope", i: oid(1) })).toString("base64url")), null);
});

test("the Mongo filter after a cursor follows the same order", () => {
  const id = (x) => `ID(${x})`;
  const cursor = { date: new Date("2026-11-03T00:00:00Z"), kind: "post", id: oid(9) };
  assert.deepEqual(afterCursorFilter("post", null, "createdAt", id), {});
  assert.deepEqual(afterCursorFilter("post", cursor, "createdAt", id), { $or: [{ createdAt: { $lt: cursor.date } }, { createdAt: cursor.date, _id: { $lt: `ID(${oid(9)})` } }] });
  // After a post on the 3rd, every bookmark of the 3rd still comes.
  assert.deepEqual(afterCursorFilter("bookmark", cursor, "sortAt", id), { $or: [{ sortAt: { $lt: cursor.date } }, { sortAt: cursor.date }] });
  // After a bookmark on the 3rd, no post of the 3rd is left.
  assert.deepEqual(afterCursorFilter("post", { ...cursor, kind: "bookmark" }, "createdAt", id), { createdAt: { $lt: cursor.date } });
});

test("post ids for the file routes", () => {
  assert.equal(postIdOf(`post:${oid(3)}`), oid(3));
  assert.equal(postIdOf(`bookmark:${oid(3)}`), null);
  assert.equal(postIdOf("post:../../etc"), null);
});

test("shared links become link posts", () => {
  assert.equal(firstUrl("look https://x.com/a/status/1)."), "https://x.com/a/status/1");
  assert.deepEqual(sharedLinkPost({ texts: ["https://www.instagram.com/reel/ABC/?igsh=1"] }), {
    sourceUrl: "https://www.instagram.com/reel/ABC/?igsh=1", title: "", note: "", platform: "instagram",
  });
  assert.deepEqual(sharedLinkPost({ title: "How we edit", texts: ["Watch this https://youtu.be/abcdefghijk"] }), {
    sourceUrl: "https://youtu.be/abcdefghijk", title: "How we edit", note: "Watch this", platform: "youtube",
  });
  assert.equal(sharedLinkPost({ url: "https://www.linkedin.com/posts/x" }).platform, "linkedin");
  assert.equal(sharedLinkPost({ texts: ["just words"] }), null);
});
