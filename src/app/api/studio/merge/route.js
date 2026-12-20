import { z } from "zod";
import { requireUser } from "@/lib/sessionAuth";
import { validateJsonBody } from "@/utils/apiValidation";
import { mergeAreaWithOrg } from "@/lib/integrations/studioAreas";
import { sharedStudioOrg } from "@/lib/integrations/studioOrgFor";

const objectId = z.string().regex(/^[a-f0-9]{24}$/i);

// POST /api/studio/merge  { areaId, orgId, dryRun? }
// The area becomes the Studio org: it takes the org's name and studioOrg. If
// another area already stands for the org, its projects, tasks, cycles, week
// tasks, ideas and notes move into this one and it is removed
// (src/lib/business/studioMerge.js decides, studioAreas.js applies).
// dryRun answers what would happen without changing anything.
// → { project|null, mergedFrom: { id, name } | null, moved: { tasks, projects, cycles } }
export async function POST(req) {
  const auth = await requireUser(req, { feature: "planner" });
  if (!auth.ok) return auth.response;
  const body = await validateJsonBody(req, z.object({ areaId: objectId, orgId: z.string().trim().min(1).max(40), dryRun: z.boolean().optional() }));
  if (!body.ok) return body.response;
  try {
    const shared = await sharedStudioOrg(auth, body.data.orgId);
    if (!shared.ok) return shared.response;
    const result = await mergeAreaWithOrg(auth.userId, { areaId: body.data.areaId, org: shared.org }, { apply: !body.data.dryRun });
    if (!result.ok) return Response.json({ error: result.error }, { status: result.status });
    return Response.json({ project: result.area, mergedFrom: result.mergedFrom, moved: result.moved, name: result.plan.target.name });
  } catch (error) {
    console.error("POST studio merge:", error);
    return Response.json({ error: "Could not merge the area." }, { status: 500 });
  }
}
