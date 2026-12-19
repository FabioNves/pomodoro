// Authenticates Movez Studio's requests (server only): a Movez hub service
// token naming the Studio user by email, checked against the hub's public key
// (HUB_ISSUER / HUB_AUDIENCE, as /api/hub/status). The decision itself is
// `authorizeStudio()` in studioAuth.js (pure, tested); this file wires it to
// the database and to the plan check.

import { connectToDB } from "@/lib/db";
import User from "@/models/User";
import StudioConnection from "@/models/StudioConnection";
import NotebookPost from "@/models/NotebookPost";
import NotebookPostFile from "@/models/NotebookPostFile";
import { byteRange, fileStream } from "@/lib/notebook/postsServer";
import { postFiles } from "@/lib/notebook/postFiles";
import { jsonError } from "@/utils/apiValidation";
import { describeAccess, denyIfLocked, loadUser } from "@/lib/access/server";
import { recordRequest, enterUsageContext } from "@/lib/usage/track";
import { verifyHubServiceToken } from "@/lib/hub-client.mjs";
import { authorizeStudio, shouldTouch } from "@/lib/integrations/studioAuth";

// Emails are checked by normalizeEmail() first (no spaces); escape the rest for an exact, case-insensitive match.
const escapeRegex = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** Accounts Studio's email may read: the one with that email first, then any that listed it. */
async function studioCandidates(email) {
  const own = await User.findOne({ email: new RegExp(`^${escapeRegex(email)}$`, "i") }).select("_id").lean();
  const listers = await StudioConnection.find({ studioEmails: email }).lean();
  const ids = [...new Set([...(own ? [String(own._id)] : []), ...listers.map((c) => c.user)])];
  const out = [];
  for (const id of ids) {
    const user = await loadUser(id);
    if (!user) continue;
    const connection = listers.find((c) => c.user === id) || (await StudioConnection.findOne({ user: id }).lean());
    out.push({ user, connection });
  }
  return out;
}

async function planAllows(user, feature) {
  if (!feature) return true;
  const access = await describeAccess(user);
  return !denyIfLocked(access.registry, access.role, [feature]);
}

/**
 * @returns {Promise<{ ok: true, userId: string } | { ok: false, response: Response }>}
 */
export async function requireStudioHub(req, { feature = "notebook", scope } = {}) {
  await connectToDB();
  const result = await authorizeStudio(req.headers.get("authorization"), {
    verify: verifyHubServiceToken,
    candidates: studioCandidates,
    planAllows: (user) => planAllows(user, feature),
  }, scope);
  if (!result.ok) return { ok: false, response: Response.json({ error: result.error, code: result.code }, { status: result.status }) };

  const userId = String(result.user._id);
  enterUsageContext({ userId, feature: feature || "other" });
  recordRequest(req, userId, { feature });
  if (shouldTouch(result.connection.lastReadAt)) {
    StudioConnection.updateOne({ _id: result.connection._id }, { $set: { lastReadAt: new Date() } }).catch(() => {});
  }
  return { ok: true, userId };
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
