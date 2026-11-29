import test from "node:test";
import assert from "node:assert/strict";
import { byRecentUse, cleanPlaylistName, foldersToMigrate, nextMembership, PLAYLIST_LIMITS } from "../src/lib/notebook/playlists.js";

const oid = (n) => n.toString(16).padStart(24, "0");

test("playlist names are trimmed, single-spaced and capped", () => {
  assert.equal(cleanPlaylistName("  Reels   to\tremake "), "Reels to remake");
  assert.equal(cleanPlaylistName("x".repeat(100)).length, PLAYLIST_LIMITS.name);
  assert.equal(cleanPlaylistName(null), "");
});

test("Save to… lists the most recently used playlists first, then by order", () => {
  const list = byRecentUse([
    { id: "a", name: "A", order: 0, lastUsedAt: null },
    { id: "b", name: "B", order: 1, lastUsedAt: "2026-11-28T10:00:00Z" },
    { id: "c", name: "C", order: 2, lastUsedAt: "2026-11-29T10:00:00Z" },
    { id: "d", name: "D", order: 3, lastUsedAt: null },
  ]);
  assert.deepEqual(list.map((p) => p.id), ["c", "b", "a", "d"]);
});

test("bookmark folders become playlists once: folders already moved are skipped", () => {
  const folders = [{ _id: oid(1), name: " ana.design " }, { _id: oid(2), name: "Lexis" }, { _id: oid(3), name: "" }];
  const done = [{ legacyFolder: oid(2) }];
  assert.deepEqual(foldersToMigrate(folders, done), [
    { folder: oid(1), name: "ana.design" },
    { folder: oid(3), name: "Instagram" },
  ]);
  assert.deepEqual(foldersToMigrate(folders, [{ legacyFolder: oid(1) }, { legacyFolder: oid(2) }, { legacyFolder: oid(3) }]), []);
  assert.deepEqual(foldersToMigrate([], []), []);
});

test("membership: add and remove keep the rest; set replaces; no duplicates", () => {
  assert.deepEqual(nextMembership(["a", "b"], { add: ["c", "a"], remove: ["b"] }), ["a", "c"]);
  assert.deepEqual(nextMembership(["a", "b"], { set: ["x", "x", "y"] }), ["x", "y"]);
  assert.deepEqual(nextMembership(undefined, { add: ["a"] }), ["a"]);
  assert.deepEqual(nextMembership(["a"], { set: [] }), []);
});
