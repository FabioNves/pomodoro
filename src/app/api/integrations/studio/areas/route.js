import { z } from "zod";
import { requireStudioHub } from "@/lib/integrations/server";
import { AREAS_SCOPE } from "@/lib/integrations/studioAuth";
import { linkOrgArea } from "@/lib/integrations/studioAreas";
import { validateJsonBody } from "@/utils/apiValidation";

// POST /api/integrations/studio/areas  { orgId, name }
// movez-studio made an organization: give it an area in the PomoDRIVE account
// connected to the Studio user (hub token, scope "areas:write", "Allow Movez
// Studio" on). The area already connected to the org is kept; an area of the
// same name with no Studio org is connected; otherwise a new area is made.
// → { area: { id, name }, created, linked } (201 when created)
export async function POST(req) {
  const auth = await requireStudioHub(req, { feature: "planner", scope: AREAS_SCOPE });
  if (!auth.ok) return auth.response;
  const body = await validateJsonBody(req, z.object({ orgId: z.string().trim().min(1).max(40), name: z.string().trim().min(1).max(120) }));
  if (!body.ok) return body.response;
  try {
    const { area, created, linked } = await linkOrgArea(auth.userId, body.data);
    return Response.json({ area: { id: String(area._id), name: area.name }, created, linked }, { status: created ? 201 : 200 });
  } catch (error) {
    console.error("POST studio area:", error);
    return Response.json({ error: "Could not make the area.", code: "error" }, { status: 500 });
  }
}
