// Authenticates another app's request by its integration key. Server only.
//
// `Authorization: Bearer pd_…` is looked up by its SHA-256 hash; a revoked
// key, a removed account or a plan without the feature behind it is refused.
// The key owner's sessions being revoked from the admin page does not revoke
// keys: they are revoked on their own, from Settings.

import { connectToDB } from "@/lib/db";
import IntegrationKey from "@/models/IntegrationKey";
import NotebookPost from "@/models/NotebookPost";
import NotebookPostFile from "@/models/NotebookPostFile";
import { byteRange, fileStream } from "@/lib/notebook/postsServer";
import { postFiles } from "@/lib/notebook/postFiles";
import { jsonError } from "@/utils/apiValidation";
import { describeAccess, denyIfLocked, loadUser } from "@/lib/access/server";
import { recordRequest, enterUsageContext } from "@/lib/usage/track";
import { bearerKey, hashKey, shouldTouch } from "@/lib/integrations/keys";

/**
 * @returns {Promise<{ ok: true, userId: string, key: object } | { ok: false, response: Response }>}
 */
export async function requireIntegrationKey(req, { scope, feature }) {
  const key = bearerKey(req.headers.get("authorization"));
  if (!key) return { ok: false, response: jsonError(401, "Send the PomoDRIVE key as a Bearer token.") };
  await connectToDB();
  const record = await IntegrationKey.findOne({ hash: hashKey(key), revokedAt: null });
  if (!record || record.scope !== scope) return { ok: false, response: jsonError(401, "This key is not valid. Make a new one in PomoDRIVE Settings.") };

  const user = await loadUser(record.user);
  if (!user) return { ok: false, response: jsonError(401, "The account behind this key no longer exists.") };
  const access = await describeAccess(user);
  const denied = feature ? denyIfLocked(access.registry, access.role, [feature]) : null;
  if (denied) return { ok: false, response: denied };

  const userId = String(user._id);
  enterUsageContext({ userId, feature: feature || "other" });
  recordRequest(req, userId, { feature });
  if (shouldTouch(record.lastUsedAt)) {
    IntegrationKey.updateOne({ _id: record._id }, { $set: { lastUsedAt: new Date() } }).catch(() => {});
  }
  return { ok: true, userId, key: record };
}

/** The settings view of a key: never the key or its hash. */
export function keyDto(record) {
  if (!record) return null;
  return {
    id: String(record._id),
    name: record.name,
    scope: record.scope,
    prefix: record.prefix,
    createdAt: record.createdAt ? new Date(record.createdAt).toISOString() : null,
    lastUsedAt: record.lastUsedAt ? new Date(record.lastUsedAt).toISOString() : null,
  };
}

/**
 * Streams one of the key owner's post files for Studio: `which` is "thumb"
 * (the thumbnail, else the image itself) or "file" (the original upload),
 * of the post's file number `index` (0 = the first). Byte ranges are
 * honoured, as the notebook's own media route does.
 */
export async function postMediaResponse(req, userId, postId, which, index = 0) {
  const post = postId ? await NotebookPost.findOne({ _id: postId, user: userId }).select("kind file thumb files width height duration").lean() : null;
  const entry = post ? postFiles(post)[index] : null;
  const fileId = !entry ? null : which === "thumb" ? entry.thumb || (entry.kind === "image" ? entry.file : null) : entry.file;
  const file = fileId ? await NotebookPostFile.findOne({ _id: fileId, user: userId, complete: true }) : null;
  if (!file) return jsonError(404, "No file for this item.");

  let range;
  try {
    range = byteRange(req.headers.get("range"), file.size);
  } catch {
    return new Response(null, { status: 416, headers: { "Content-Range": `bytes */${file.size}`, "Accept-Ranges": "bytes" } });
  }
  const span = range || { start: 0, end: file.size - 1 };
  const name = (file.name || "file").replace(/["\r\n]/g, "");
  return new Response(fileStream(file, span), {
    status: range ? 206 : 200,
    headers: {
      "Content-Type": file.mime,
      "Content-Length": String(span.end - span.start + 1),
      "Accept-Ranges": "bytes",
      "Cache-Control": "private, max-age=3600",
      "Content-Disposition": `inline; filename="${name}"`,
      "X-Content-Type-Options": "nosniff",
      ...(range ? { "Content-Range": `bytes ${span.start}-${span.end}/${file.size}` } : {}),
    },
  });
}
