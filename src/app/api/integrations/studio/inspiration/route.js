import mongoose from "mongoose";
import { z } from "zod";
import { connectToDB } from "@/lib/db";
import NotebookPost from "@/models/NotebookPost";
import NotebookBookmark from "@/models/NotebookBookmark";
import NotebookBookmarkFolder from "@/models/NotebookBookmarkFolder";
import NotebookPlaylist from "@/models/NotebookPlaylist";
import { validateSearchParams, jsonError } from "@/utils/apiValidation";
import { requireStudioHub } from "@/lib/integrations/server";
import { afterCursorFilter, bookmarkItem, decodeCursor, mergePage, postItem } from "@/lib/integrations/studioItems";

// GET /api/integrations/studio/inspiration?cursor=&limit=1..100&kind=post|bookmark|all
// Movez Studio reads the user's saved posts and Instagram bookmarks (not the
// dismissed ones) as one list, newest first. Auth: a Movez hub service token
// naming the Studio user's email, for an account that allows Movez Studio
// (Settings → Connections); see requireStudioHub().

const query = z.object({
  cursor: z.string().max(400).optional(),
  limit: z.coerce.number().int().min(1).max(100).default(50),
  kind: z.enum(["post", "bookmark", "all"]).default("all"),
});

const toId = (id) => new mongoose.Types.ObjectId(id);

export async function GET(req) {
  const auth = await requireStudioHub(req, { feature: "notebook" });
  if (!auth.ok) return auth.response;
  const parsed = validateSearchParams(req, query);
  if (!parsed.ok) return parsed.response;
  const { limit, kind } = parsed.data;
  const cursor = decodeCursor(parsed.data.cursor);
  if (parsed.data.cursor && !cursor) return jsonError(400, "Invalid cursor");

  try {
    await connectToDB();
    const origin = new URL(req.url).origin;
    const thumbUrl = (post) => (post.thumb || (post.kind === "image" && post.file) ? `${origin}/api/integrations/studio/inspiration/thumb?id=post:${post._id}` : null);

    const posts = kind === "bookmark" ? [] : await NotebookPost.find({ user: auth.userId, ...afterCursorFilter("post", cursor, "createdAt", toId) })
      .sort({ createdAt: -1, _id: -1 }).limit(limit + 1).lean();

    const bookmarks = kind === "post" ? [] : await NotebookBookmark.aggregate([
      { $match: { user: auth.userId, dismissed: { $ne: true } } },
      { $addFields: { sortAt: { $ifNull: ["$savedAt", "$createdAt"] } } },
      { $match: afterCursorFilter("bookmark", cursor, "sortAt", toId) },
      { $sort: { sortAt: -1, _id: -1 } },
      { $limit: limit + 1 },
    ]);
    const folderIds = [...new Set(bookmarks.map((b) => b.folder).filter(Boolean).map(String))];
    const folders = folderIds.length
      ? new Map((await NotebookBookmarkFolder.find({ _id: { $in: folderIds }, user: auth.userId }).select("name").lean()).map((f) => [String(f._id), f.name]))
      : new Map();

    const playlistIds = [...new Set([...posts, ...bookmarks].flatMap((x) => (x.playlists || []).map(String)))];
    const playlistNames = playlistIds.length
      ? new Map((await NotebookPlaylist.find({ _id: { $in: playlistIds }, user: auth.userId }).select("name").lean()).map((p) => [String(p._id), p.name]))
      : new Map();

    const page = mergePage(
      posts.map((p) => postItem(p, thumbUrl(p), playlistNames)),
      bookmarks.map((b) => bookmarkItem(b, b.folder ? folders.get(String(b.folder)) : "", playlistNames)),
      limit,
    );
    return Response.json(page, { headers: { "Cache-Control": "private, no-store" } });
  } catch (error) {
    console.error("[integrations] studio inspiration failed", error);
    return jsonError(500, "Could not list the saved posts.");
  }
}
