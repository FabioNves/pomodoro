// Playlists of saved posts and Instagram bookmarks: limits and the pure rules
// shared by the routes and the browser (tests in tests/playlists.test.mjs).

export const PLAYLIST_LIMITS = { name: 60, count: 200, ids: 200 };

/** A name as stored: trimmed, single spaces, capped. */
export function cleanPlaylistName(name) {
  return String(name || "").replace(/\s+/g, " ").trim().slice(0, PLAYLIST_LIMITS.name);
}

/**
 * Playlists for the "Save to…" sheet: the most recently used first, then the
 * rest in their own order. Each entry needs `id`, `order`, `lastUsedAt`.
 */
export function byRecentUse(playlists) {
  return [...playlists].sort((a, b) => {
    const ta = a.lastUsedAt ? new Date(a.lastUsedAt).getTime() : 0;
    const tb = b.lastUsedAt ? new Date(b.lastUsedAt).getTime() : 0;
    return tb - ta || (a.order ?? 0) - (b.order ?? 0) || String(a.name).localeCompare(String(b.name));
  });
}

/**
 * Which bookmark folders still need a playlist: the ones no playlist was made
 * from yet (`legacyFolder`). Run once per folder, so a folder deleted or
 * renamed later never comes back as a second playlist.
 * @returns {{ folder: string, name: string }[]}
 */
export function foldersToMigrate(folders, playlists) {
  const done = new Set(playlists.map((p) => (p.legacyFolder ? String(p.legacyFolder) : "")).filter(Boolean));
  return folders.filter((f) => !done.has(String(f._id ?? f.id))).map((f) => ({ folder: String(f._id ?? f.id), name: cleanPlaylistName(f.name) || "Instagram" }));
}

/** The membership after a change: `add` and `remove` are lists of playlist ids. */
export function nextMembership(current = [], { add = [], remove = [], set = null } = {}) {
  if (Array.isArray(set)) return [...new Set(set.map(String))];
  const out = new Set(current.map(String));
  for (const id of add) out.add(String(id));
  for (const id of remove) out.delete(String(id));
  return [...out];
}
