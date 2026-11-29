import { requireIntegrationKey, postMediaResponse } from "@/lib/integrations/server";
import { INTEGRATIONS } from "@/lib/integrations/keys";
import { postIdOf } from "@/lib/integrations/studioItems";
import { jsonError } from "@/utils/apiValidation";

// GET /api/integrations/studio/inspiration/thumb?id=post:<id>
// A saved post's thumbnail (or the image itself when it has none), for Studio's cards.
// Auth: the user's Movez Studio key. Bookmarks have no file: 404.

export const maxDuration = 120;

export async function GET(req) {
  const auth = await requireIntegrationKey(req, { scope: INTEGRATIONS["movez-studio"].scope, feature: "notebook" });
  if (!auth.ok) return auth.response;
  const id = new URL(req.url).searchParams.get("id");
  if (!id?.startsWith("post:")) return jsonError(404, "Only saved posts have files.");
  try {
    return await postMediaResponse(req, auth.userId, postIdOf(id), "thumb");
  } catch (error) {
    console.error("[integrations] studio thumb failed", error);
    return jsonError(500, "Could not read the file.");
  }
}
