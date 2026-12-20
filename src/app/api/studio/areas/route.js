import { z } from "zod";
import { requireUser } from "@/lib/sessionAuth";
import { validateJsonBody } from "@/utils/apiValidation";
import { linkOrgArea } from "@/lib/integrations/studioAreas";
import { sharedStudioOrg } from "@/lib/integrations/studioOrgFor";

// POST /api/studio/areas  { orgId }
// "Add as area" (Planner → Areas → Overview): the Studio org gets its area in
// this account, as when Studio creates an org (the connected area is kept, a
// same-name one is connected, else one is made). Needs "Allow Movez Studio".
// → { project, created, linked } (project: the area, as GET /api/projects lists it)
export async function POST(req) {
  const auth = await requireUser(req, { feature: "planner" });
  if (!auth.ok) return auth.response;
  const body = await validateJsonBody(req, z.object({ orgId: z.string().trim().min(1).max(40) }));
  if (!body.ok) return body.response;
  try {
    const shared = await sharedStudioOrg(auth, body.data.orgId);
    if (!shared.ok) return shared.response;
    const { area, created, linked } = await linkOrgArea(auth.userId, { orgId: shared.org.id, name: shared.org.name });
    return Response.json({ project: area.toObject(), created, linked }, { status: created ? 201 : 200 });
  } catch (error) {
    console.error("POST studio area (account):", error);
    return Response.json({ error: "Could not make the area." }, { status: 500 });
  }
}
