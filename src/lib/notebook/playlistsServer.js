// Playlists on the server: the one-time move of bookmark folders into
// playlists, DTOs and membership checks. Server only.

import NotebookPlaylist from "@/models/NotebookPlaylist";
import NotebookBookmark from "@/models/NotebookBookmark";
import NotebookBookmarkFolder from "@/models/NotebookBookmarkFolder";
import NotebookPost from "@/models/NotebookPost";
import { apiError } from "@/lib/notebook/server";
import { foldersToMigrate } from "@/lib/notebook/playlists";

export function playlistDto(p, counts = null) {
  return {
    id: String(p._id),
    name: p.name,
    order: p.order || 0,
    lastUsedAt: p.lastUsedAt || null,
    posts: counts?.posts?.get(String(p._id)) || 0,
    bookmarks: counts?.bookmarks?.get(String(p._id)) || 0,
  };
}

/**
 * Bookmark folders become playlists, once per folder: each gets a playlist of
 * the same name, and its bookmarks join it. The folders themselves are kept
 * (nothing is lost; the old Bookmarks view still reads them).
 */
export async function ensurePlaylists(userId) {
  const folders = await NotebookBookmarkFolder.find({ user: userId }).select("name").lean();
  if (!folders.length) return 0;
  const existing = await NotebookPlaylist.find({ user: userId, legacyFolder: { $ne: null } }).select("legacyFolder").lean();
  const todo = foldersToMigrate(folders, existing);
  if (!todo.length) return 0;
  let order = await NotebookPlaylist.countDocuments({ user: userId });
  for (const { folder, name } of todo) {
    const playlist = await NotebookPlaylist.create({ user: userId, name, order: order++, legacyFolder: folder });
    await NotebookBookmark.updateMany({ user: userId, folder }, { $addToSet: { playlists: playlist._id } });
  }
  return todo.length;
}

/** Member counts per playlist, for the list. */
export async function playlistCounts(userId) {
  const count = (Model, extra = {}) =>
    Model.aggregate([
      { $match: { user: userId, ...extra } },
      { $unwind: "$playlists" },
      { $group: { _id: "$playlists", n: { $sum: 1 } } },
    ]).then((rows) => new Map(rows.map((r) => [String(r._id), r.n])));
  const [posts, bookmarks] = await Promise.all([count(NotebookPost), count(NotebookBookmark, { dismissed: { $ne: true } })]);
  return { posts, bookmarks };
}

/** Throws a 404 unless every id is one of this user's playlists. */
export async function checkPlaylists(userId, ids) {
  const unique = [...new Set(ids.map(String))];
  if (!unique.length) return unique;
  const found = await NotebookPlaylist.countDocuments({ user: userId, _id: { $in: unique } });
  if (found !== unique.length) throw apiError(404, "Playlist not found");
  return unique;
}

/** Marks playlists as just used (orders the "Save to…" chips). */
export function touchPlaylists(userId, ids) {
  if (!ids.length) return Promise.resolve();
  return NotebookPlaylist.updateMany({ user: userId, _id: { $in: ids } }, { $set: { lastUsedAt: new Date() } });
}
