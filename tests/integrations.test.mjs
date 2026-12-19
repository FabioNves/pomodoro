import test from "node:test";
import assert from "node:assert/strict";
import { AREAS_SCOPE, authorizeStudio, normalizeStudioEmails, shouldTouch, STUDIO_SCOPE } from "../src/lib/integrations/studioAuth.js";
import { afterCursorFilter, bookmarkItem, comesBefore, decodeCursor, encodeCursor, mergePage, postIdOf, postItem } from "../src/lib/integrations/studioItems.js";
import { firstUrl, sharedLinkPost } from "../src/lib/notebook/share.js";

const oid = (n) => n.toString(16).padStart(24, "0");

test("lastReadAt is written at most once a minute", () => {
  const now = Date.parse("2026-11-28T12:00:00Z");
  assert.ok(shouldTouch(null, now));
  assert.ok(!shouldTouch(new Date(now - 30_000), now));
  assert.ok(shouldTouch(new Date(now - 61_000), now));
});

// Studio signs in with a hub service token; authorizeStudio() decides, given the lookups.
const svc = (claims = {}) => ({ typ: "svc", sub: "studio-user", jti: "j", exp: 1, email: "ana@studio.com", scope: [STUDIO_SCOPE], ...claims });
function deps({ payload = svc(), accounts = [], plan = true } = {}) {
  return {
    verify: async (header) => (header === "Bearer good" ? payload : null),
    // own account first, then accounts that listed the email
    candidates: async (email) => accounts.filter((a) => a.user.email === email || a.connection?.studioEmails?.includes(email)),
    planAllows: async () => plan,
  };
}
const account = (email, enabled, studioEmails = []) => ({ user: { _id: email, email }, connection: { _id: `c-${email}`, enabled, studioEmails } });

test("studio: a missing or invalid token, a wrong scope or no email is 401 bad_token", async () => {
  for (const [header, payload] of [[null, svc()], ["Bearer bad", svc()], ["Bearer good", svc({ scope: ["status:read"] })], ["Bearer good", svc({ scope: undefined })], ["Bearer good", svc({ email: undefined })], ["Bearer good", svc({ email: "not-an-email" })]]) {
    const r = await authorizeStudio(header, deps({ payload, accounts: [account("ana@studio.com", true)] }));
    assert.deepEqual([r.ok, r.status, r.code], [false, 401, "bad_token"], `${header} ${JSON.stringify(payload)}`);
  }
});

test("studio: an email no account has is 404 no_account", async () => {
  const r = await authorizeStudio("Bearer good", deps({ accounts: [account("bo@x.com", true)] }));
  assert.deepEqual([r.ok, r.status, r.code], [false, 404, "no_account"]);
});

test("studio: the switch off is 403 not_allowed; on is allowed, matched case-insensitively", async () => {
  const off = await authorizeStudio("Bearer good", deps({ accounts: [account("ana@studio.com", false)] }));
  assert.deepEqual([off.ok, off.status, off.code], [false, 403, "not_allowed"]);
  const on = await authorizeStudio("Bearer good", deps({ payload: svc({ email: "ANA@Studio.com" }), accounts: [account("ana@studio.com", true)] }));
  assert.equal(on.ok, true);
  assert.equal(on.user.email, "ana@studio.com");
  assert.equal(on.email, "ana@studio.com");
});

test("studio: an extra Studio email reads the account that listed it", async () => {
  const r = await authorizeStudio("Bearer good", deps({ accounts: [account("me@pomodrive.com", true, ["ana@studio.com"])] }));
  assert.equal(r.ok, true);
  assert.equal(r.user.email, "me@pomodrive.com");
});

test("studio: a plan without saved posts is 403 plan", async () => {
  const r = await authorizeStudio("Bearer good", deps({ accounts: [account("ana@studio.com", true)], plan: false }));
  assert.deepEqual([r.ok, r.status, r.code], [false, 403, "plan"]);
});

test("studio: a route asks for its own scope (areas:write), and the other scope is refused", async () => {
  const areas = svc({ scope: [AREAS_SCOPE] });
  const ok = await authorizeStudio("Bearer good", deps({ payload: areas, accounts: [account("ana@studio.com", true)] }), AREAS_SCOPE);
  assert.equal(ok.ok, true);
  const wrong = await authorizeStudio("Bearer good", deps({ payload: areas, accounts: [account("ana@studio.com", true)] }));
  assert.deepEqual([wrong.ok, wrong.status, wrong.code], [false, 401, "bad_token"]);
  const read = await authorizeStudio("Bearer good", deps({ accounts: [account("ana@studio.com", true)] }), AREAS_SCOPE);
  assert.equal(read.code, "bad_token");
  const plan = await authorizeStudio("Bearer good", deps({ payload: areas, accounts: [account("ana@studio.com", true)], plan: false }), AREAS_SCOPE);
  assert.equal(plan.code, "plan");
  assert.ok(!/saved posts/.test(plan.error));
});

test("studio emails: valid, lower case, deduped, own one dropped, at most 3", () => {
  assert.deepEqual(normalizeStudioEmails([" A@x.com", "a@x.com", "me@p.com", ""], "Me@P.com"), { ok: true, emails: ["a@x.com"] });
  assert.equal(normalizeStudioEmails(["nope"]).ok, false);
  assert.equal(normalizeStudioEmails(["a@x.com", "b@x.com", "c@x.com", "d@x.com"]).ok, false);
});

test("a post maps to the Studio item contract", () => {
  const post = { _id: oid(1), platform: "tiktok", sourceUrl: "https://tiktok.com/@a/video/1", title: "Hook", note: "Great opener", kind: "video", width: 1080, height: 1920, duration: 14.5, tags: ["reels"], createdAt: new Date("2026-11-20T10:00:00Z") };
  assert.deepEqual(postItem(post, "https://x/thumb"), {
    id: `post:${oid(1)}`, kind: "post", platform: "tiktok", url: "https://tiktok.com/@a/video/1", title: "Hook", caption: "Great opener", author: "",
    media: "video", thumbUrl: "https://x/thumb", width: 1080, height: 1920, duration: 14.5, tags: ["reels"], savedAt: "2026-11-20T10:00:00.000Z", folder: "", files: [], playlists: [],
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

test("items carry their playlist names, in their own order; unknown ids are left out", () => {
  const names = new Map([[oid(7), "Hooks"], [oid(8), "Remake"]]);
  const post = { _id: oid(3), kind: "link", createdAt: new Date("2026-11-20T00:00:00Z"), playlists: [oid(8), oid(9), oid(7)] };
  assert.deepEqual(postItem(post, null, names).playlists, ["Remake", "Hooks"]);
  const b = { _id: oid(4), kind: "reel", url: "https://www.instagram.com/reel/A/", savedAt: new Date("2026-11-01T00:00:00Z"), playlists: [oid(7)] };
  assert.deepEqual(bookmarkItem(b, "", names).playlists, ["Hooks"]);
  assert.deepEqual(bookmarkItem({ ...b, playlists: undefined }).playlists, []);
});
