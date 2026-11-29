import { z } from "zod";
import { connectToDB } from "@/lib/db";
import NotebookPost from "@/models/NotebookPost";
import NotebookBookmark from "@/models/NotebookBookmark";
import { requireUser } from "@/lib/sessionAuth";
import { validateJsonBody } from "@/utils/apiValidation";
import { SIGN_IN, objectId, run } from "@/lib/notebook/server";
import { PLAYLIST_LIMITS } from "@/lib/notebook/playlists";
import { checkPlaylists, touchPlaylists } from "@/lib/notebook/playlistsServer";

const ids = z.array(objectId).max(PLAYLIST_LIMITS.ids).default([]);

// POST /api/notebook/playlists/members
// { posts?: [ids], bookmarks?: [ids], add?: [playlistIds], remove?: [playlistIds] }
//   adds or removes many posts and bookmarks at once (selection mode);
// { posts?|bookmarks?, set: [playlistIds] }
//   gives them exactly these playlists (the "Save to…" sheet).
export async function POST(req) {
  const auth = await requireUser(req, SIGN_IN);
  if (!auth.ok) return auth.response;
  const body = await validateJsonBody(
    req,
    z
      .object({ posts: ids, bookmarks: ids, add: ids, remove: ids, set: z.array(objectId).max(PLAYLIST_LIMITS.count).optional() })
      .refine((v) => v.posts.length || v.bookmarks.length, "Pick posts or bookmarks")
      .refine((v) => v.set || v.add.length || v.remove.length, "Pick playlists"),
  );
  if (!body.ok) return body.response;

  return run("POST playlist members", async () => {
    await connectToDB();
    const { posts, bookmarks, add, remove, set } = body.data;
    const touched = await checkPlaylists(auth.userId, set || [...add, ...remove]);
    const update = set
      ? { $set: { playlists: [...new Set(set)] } }
      : { ...(add.length ? { $addToSet: { playlists: { $each: add } } } : {}) };
    const apply = async (Model, list) => {
      if (!list.length) return 0;
      const filter = { user: auth.userId, _id: { $in: list } };
      let changed = 0;
      if (set || add.length) changed += (await Model.updateMany(filter, update)).modifiedCount || 0;
      if (!set && remove.length) changed += (await Model.updateMany(filter, { $pull: { playlists: { $in: remove } } })).modifiedCount || 0;
      return changed;
    };
    const [p, b] = await Promise.all([apply(NotebookPost, posts), apply(NotebookBookmark, bookmarks)]);
    await touchPlaylists(auth.userId, set || add);
    return Response.json({ ok: true, changed: p + b, playlists: touched });
  });
}
