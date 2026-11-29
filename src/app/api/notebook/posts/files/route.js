import { z } from "zod";
import { connectToDB } from "@/lib/db";
import NotebookPost from "@/models/NotebookPost";
import { requireUser } from "@/lib/sessionAuth";
import { validateJsonBody } from "@/utils/apiValidation";
import { SIGN_IN, objectId, run, apiError } from "@/lib/notebook/server";
import { postDto, filesOf, claimEntries, fileEntry, deleteFiles, storageLimits, storageUsed } from "@/lib/notebook/postsServer";
import { MAX_POST_FILES, fieldsForFiles, postFiles } from "@/lib/notebook/postFiles";

// The files of an existing saved post: add screenshots (finished uploads, as
// in POST /api/notebook/posts) or remove one. files[0] stays mirrored in the
// post's file/thumb fields (fieldsForFiles), so older readers keep working.

async function storage(userId) {
  const limits = storageLimits();
  return { used: await storageUsed(userId), quota: limits.quota, maxFile: limits.maxFile };
}

// POST /api/notebook/posts/files  { id, files: [{ fileId, thumbId?, width?, height?, duration? }] }
export async function POST(req) {
  const auth = await requireUser(req, SIGN_IN);
  if (!auth.ok) return auth.response;
  const body = await validateJsonBody(req, z.object({ id: objectId, files: z.array(fileEntry).min(1).max(MAX_POST_FILES) }));
  if (!body.ok) return body.response;

  return run("POST posts/files", async () => {
    await connectToDB();
    const post = await NotebookPost.findOne({ _id: body.data.id, user: auth.userId });
    if (!post) throw apiError(404, "Post not found");
    const current = postFiles(post);
    if (current.length + body.data.files.length > MAX_POST_FILES) {
      throw apiError(400, `A post holds at most ${MAX_POST_FILES} files (${MAX_POST_FILES - current.length} more fit)`);
    }
    const added = await claimEntries(auth.userId, body.data.files);
    post.set(fieldsForFiles([...current, ...added]));
    await post.save();
    return Response.json({ post: postDto(post, await filesOf([post])), storage: await storage(auth.userId) });
  });
}

// DELETE /api/notebook/posts/files  { id, index }  — removes one file (and its thumbnail).
export async function DELETE(req) {
  const auth = await requireUser(req, SIGN_IN);
  if (!auth.ok) return auth.response;
  const body = await validateJsonBody(req, z.object({ id: objectId, index: z.number().int().min(0).max(MAX_POST_FILES) }));
  if (!body.ok) return body.response;

  return run("DELETE posts/files", async () => {
    await connectToDB();
    const post = await NotebookPost.findOne({ _id: body.data.id, user: auth.userId });
    if (!post) throw apiError(404, "Post not found");
    const current = postFiles(post);
    const gone = current[body.data.index];
    if (!gone) throw apiError(404, "That file is not in this post");
    const rest = current.filter((_, i) => i !== body.data.index);
    if (!rest.length && !post.sourceUrl) throw apiError(400, "This is the post's only file: delete the post instead");
    post.set(fieldsForFiles(rest));
    await post.save();
    await deleteFiles([gone.file, gone.thumb]);
    return Response.json({ post: postDto(post, await filesOf([post])), storage: await storage(auth.userId) });
  });
}
