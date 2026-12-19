import { z } from "zod";
import Project from "@/models/Project";
import { requireStudioHub } from "@/lib/integrations/server";
import { AREAS_SCOPE } from "@/lib/integrations/studioAuth";
import { validateJsonBody } from "@/utils/apiValidation";

const escapeRegex = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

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
  const { orgId, name } = body.data;
  const base = { user: auth.userId, isTemporary: { $ne: true } };
  const dto = (area) => ({ id: String(area._id), name: area.name });
  try {
    const connected = await Project.findOne({ ...base, studioOrg: orgId });
    if (connected) return Response.json({ area: dto(connected), created: false, linked: false });

    const same = await Project.findOne({
      ...base,
      name: new RegExp(`^\\s*${escapeRegex(name)}\\s*$`, "i"),
      $or: [{ studioOrg: null }, { studioOrg: { $exists: false } }, { studioOrg: "" }],
    });
    if (same) {
      same.studioOrg = orgId;
      await same.save();
      return Response.json({ area: dto(same), created: false, linked: true });
    }

    const area = await Project.create({ name: name.slice(0, 80), user: auth.userId, isTemporary: false, studioOrg: orgId });
    return Response.json({ area: dto(area), created: true, linked: false }, { status: 201 });
  } catch (error) {
    console.error("POST studio area:", error);
    return Response.json({ error: "Could not make the area.", code: "error" }, { status: 500 });
  }
}
