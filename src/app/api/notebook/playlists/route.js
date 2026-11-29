import { z } from "zod";
import { connectToDB } from "@/lib/db";
import NotebookPlaylist from "@/models/NotebookPlaylist";
import NotebookPost from "@/models/NotebookPost";
import NotebookBookmark from "@/models/NotebookBookmark";
import { requireUser } from "@/lib/sessionAuth";
import { validateJsonBody } from "@/utils/apiValidation";
import { SIGN_IN, objectId, run, apiError } from "@/lib/notebook/server";
import { PLAYLIST_LIMITS, cleanPlaylistName } from "@/lib/notebook/playlists";
import { ensurePlaylists, playlistCounts, playlistDto } from "@/lib/notebook/playlistsServer";

const name = z.string().transform(cleanPlaylistName).pipe(z.string().min(1, "Name the playlist"));

// GET /api/notebook/playlists — the playlists in their order, with member
// counts. Bookmark folders not moved into playlists yet are moved first.
export async function GET(req) {
  const auth = await requireUser(req, SIGN_IN);
  if (!auth.ok) return auth.response;
  return run("GET playlists", async () => {
    await connectToDB();
    await ensurePlaylists(auth.userId);
    const [playlists, counts] = await Promise.all([
      NotebookPlaylist.find({ user: auth.userId }).sort({ order: 1, createdAt: 1 }).lean(),
      playlistCounts(auth.userId),
    ]);
    return Response.json({ playlists: playlists.map((p) => playlistDto(p, counts)) });
  });
}

// POST /api/notebook/playlists  { name } — a new playlist, at the end.
export async function POST(req) {
  const auth = await requireUser(req, SIGN_IN);
  if (!auth.ok) return auth.response;
  const body = await validateJsonBody(req, z.object({ name }));
  if (!body.ok) return body.response;
  return run("POST playlist", async () => {
    await connectToDB();
    const count = await NotebookPlaylist.countDocuments({ user: auth.userId });
    if (count >= PLAYLIST_LIMITS.count) throw apiError(400, `At most ${PLAYLIST_LIMITS.count} playlists`);
    const existing = await NotebookPlaylist.findOne({ user: auth.userId, name: body.data.name }).collation({ locale: "en", strength: 2 });
    if (existing) return Response.json({ playlist: playlistDto(existing), existing: true });
    const playlist = await NotebookPlaylist.create({ user: auth.userId, name: body.data.name, order: count, lastUsedAt: new Date() });
    return Response.json({ playlist: playlistDto(playlist) }, { status: 201 });
  });
}

// PATCH /api/notebook/playlists  { id, name } renames; { order: [ids] } reorders.
export async function PATCH(req) {
  const auth = await requireUser(req, SIGN_IN);
  if (!auth.ok) return auth.response;
  const body = await validateJsonBody(
    req,
    z.union([z.object({ id: objectId, name }), z.object({ order: z.array(objectId).min(1).max(PLAYLIST_LIMITS.count) })]),
  );
  if (!body.ok) return body.response;
  return run("PATCH playlists", async () => {
    await connectToDB();
    if (body.data.order) {
      await NotebookPlaylist.bulkWrite(
        body.data.order.map((id, order) => ({ updateOne: { filter: { _id: id, user: auth.userId }, update: { $set: { order } } } })),
        { ordered: false },
      );
      return Response.json({ ok: true });
    }
    const playlist = await NotebookPlaylist.findOneAndUpdate({ _id: body.data.id, user: auth.userId }, { $set: { name: body.data.name } }, { new: true });
    if (!playlist) throw apiError(404, "Playlist not found");
    return Response.json({ playlist: playlistDto(playlist) });
  });
}

// DELETE /api/notebook/playlists  { id } — the playlist only: its posts and
// bookmarks stay, just no longer in it.
export async function DELETE(req) {
  const auth = await requireUser(req, SIGN_IN);
  if (!auth.ok) return auth.response;
  const body = await validateJsonBody(req, z.object({ id: objectId }));
  if (!body.ok) return body.response;
  return run("DELETE playlist", async () => {
    await connectToDB();
    const playlist = await NotebookPlaylist.findOneAndDelete({ _id: body.data.id, user: auth.userId });
    if (!playlist) throw apiError(404, "Playlist not found");
    await Promise.all([
      NotebookPost.updateMany({ user: auth.userId, playlists: playlist._id }, { $pull: { playlists: playlist._id } }),
      NotebookBookmark.updateMany({ user: auth.userId, playlists: playlist._id }, { $pull: { playlists: playlist._id } }),
    ]);
    return Response.json({ ok: true, id: String(playlist._id) });
  });
}
