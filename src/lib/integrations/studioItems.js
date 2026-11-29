// What Movez Studio reads as inspiration: saved posts and Instagram bookmarks
// as one list, newest first, with an opaque cursor. Pure functions (no models;
// only the pure postFiles.js), so the route and the tests share them.
//
// Order: by date (a post's createdAt, a bookmark's savedAt or else createdAt)
// descending, then posts before bookmarks, then id descending. A cursor names
// the last item sent, and the next page is everything after it in that order.

import { postFiles } from "../notebook/postFiles.js";

const KIND_RANK = { post: 1, bookmark: 0 };

/** The date an item is sorted by. */
export function sortDateOf(kind, doc) {
  const value = kind === "bookmark" ? doc.savedAt || doc.createdAt : doc.createdAt;
  return new Date(value || 0);
}

export function encodeCursor(item) {
  const [kind, id] = item.id.split(":");
  return Buffer.from(JSON.stringify({ t: item.savedAt, k: kind, i: id })).toString("base64url");
}

/** The cursor's position, or null when it is missing or malformed. */
export function decodeCursor(value) {
  if (!value) return null;
  try {
    const { t, k, i } = JSON.parse(Buffer.from(String(value), "base64url").toString("utf8"));
    const date = new Date(t);
    if (Number.isNaN(date.getTime()) || !(k in KIND_RANK) || !/^[0-9a-f]{24}$/i.test(i)) return null;
    return { date, kind: k, id: i };
  } catch {
    return null;
  }
}

/** True when `a` comes before `b` in the list. Items are { kind, date, id }. */
export function comesBefore(a, b) {
  if (a.date.getTime() !== b.date.getTime()) return a.date > b.date;
  if (a.kind !== b.kind) return KIND_RANK[a.kind] > KIND_RANK[b.kind];
  return a.id > b.id;
}

/**
 * The Mongo filter for the items of `kind` that come after the cursor, on a
 * date field named `field` (an aggregation field for bookmarks). Ids compare
 * as ObjectIds in Mongo and as hex strings here: the same order.
 */
export function afterCursorFilter(kind, cursor, field, toId) {
  if (!cursor) return {};
  const sameDate = { [field]: cursor.date };
  const later = { [field]: { $lt: cursor.date } };
  if (KIND_RANK[kind] < KIND_RANK[cursor.kind]) return { $or: [later, sameDate] };
  if (KIND_RANK[kind] > KIND_RANK[cursor.kind]) return later;
  return { $or: [later, { ...sameDate, _id: { $lt: toId(cursor.id) } }] };
}

/** Playlist names of an item, in its own order; unknown ids are left out. */
export function namesOf(ids = [], names = new Map()) {
  return (ids || []).map((id) => names.get(String(id))).filter(Boolean);
}

function media(kind) {
  return kind === "image" || kind === "video" ? kind : "link";
}

/**
 * A saved post as Studio sees it. `thumbUrl` is built by the caller (it needs
 * the site's origin) and passed in, or null. `playlistNames` maps playlist id → name.
 */
export function postItem(post, thumbUrl = null, playlistNames = new Map()) {
  return {
    id: `post:${post._id}`,
    kind: "post",
    platform: post.platform || "other",
    url: post.sourceUrl || "",
    title: post.title || "",
    caption: post.note || "",
    author: "",
    media: media(post.kind),
    thumbUrl,
    width: post.width || 0,
    height: post.height || 0,
    duration: post.duration || 0,
    tags: post.tags || [],
    savedAt: sortDateOf("post", post).toISOString(),
    folder: "",
    // Every file of the post (screenshots), fetched one by one with
    // /file?id=post:<id>&index=<n>; index 0 is the one thumbUrl shows.
    files: postFiles(post).map((f, index) => ({ index, media: f.kind, width: f.width, height: f.height, duration: f.duration })),
    playlists: namesOf(post.playlists, playlistNames),
  };
}

/** The `index` query parameter of the file/thumb routes: a whole number ≥ 0, default 0, or null when malformed. */
export function fileIndexOf(value) {
  if (value == null || value === "") return 0;
  return /^\d{1,2}$/.test(String(value)) ? Number(value) : null;
}

/** An Instagram bookmark as Studio sees it (no file of its own, so no thumbnail). */
export function bookmarkItem(bookmark, folderName = "", playlistNames = new Map()) {
  return {
    id: `bookmark:${bookmark._id}`,
    kind: "bookmark",
    platform: "instagram",
    url: bookmark.url || "",
    title: bookmark.ownerName || "",
    caption: bookmark.caption || "",
    author: bookmark.ownerUsername || "",
    media: bookmark.kind === "reel" ? "video" : "image",
    thumbUrl: null,
    width: 0,
    height: 0,
    duration: 0,
    tags: [],
    savedAt: sortDateOf("bookmark", bookmark).toISOString(),
    folder: folderName || "",
    playlists: namesOf(bookmark.playlists, playlistNames),
  };
}

/**
 * Merges two lists already in order into one page of `limit` items, with the
 * cursor for the next page (null when nothing is left).
 */
export function mergePage(posts, bookmarks, limit) {
  const pos = (item) => ({ kind: item.kind, date: new Date(item.savedAt), id: item.id.split(":")[1] });
  const all = [...posts, ...bookmarks].sort((a, b) => (comesBefore(pos(a), pos(b)) ? -1 : comesBefore(pos(b), pos(a)) ? 1 : 0));
  const items = all.slice(0, limit);
  const nextCursor = all.length > limit ? encodeCursor(items[items.length - 1]) : null;
  return { items, nextCursor };
}

/** "post:<id>" → the id, or null. */
export function postIdOf(value) {
  const match = /^post:([0-9a-f]{24})$/i.exec(String(value || ""));
  return match ? match[1] : null;
}
