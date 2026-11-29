import { requireIntegrationKey, postMediaResponse } from "@/lib/integrations/server";
import { INTEGRATIONS } from "@/lib/integrations/keys";
import { fileIndexOf, postIdOf } from "@/lib/integrations/studioItems";
import { jsonError } from "@/utils/apiValidation";

// GET /api/integrations/studio/inspiration/thumb?id=post:<id>&index=<n>   (n defaults to 0)
// A saved post's thumbnail (or the image itself when it has none), for Studio's cards.
// Auth: the user's Movez Studio key. Bookmarks have no file: 404.

export const maxDuration = 120;

export async function GET(req) {
  const auth = await requireIntegrationKey(req, { scope: INTEGRATIONS["movez-studio"].scope, feature: "notebook" });
  if (!auth.ok) return auth.response;
  const params = new URL(req.url).searchParams;
  const id = params.get("id");
  if (!id?.startsWith("post:")) return jsonError(404, "Only saved posts have files.");
  const index = fileIndexOf(params.get("index"));
  if (index === null) return jsonError(400, "index must be a whole number.");
  try {
    return await postMediaResponse(req, auth.userId, postIdOf(id), "thumb", index);
  } catch (error) {
    console.error("[integrations] studio thumb failed", error);
    return jsonError(500, "Could not read the file.");
  }
}
