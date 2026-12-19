import { z } from "zod";
import { connectToDB } from "@/lib/db";
import Project from "@/models/Project";
import Business from "@/models/Business";
import { requireUser } from "@/lib/sessionAuth";
import { validateJsonBody } from "@/utils/apiValidation";
import { SIGN_IN, objectId, run, apiError, assertBusiness, areaDto } from "@/lib/business/server";

// GET /api/business/areas
// The user's areas (Planner projects: Lexis Hub, UniEuropeia, My tasks…),
// each with the business linked to it, and the businesses not linked to an
// area yet. → { areas: [{ id, name, color, business }], unlinked: [{ id, name }] }
export async function GET(req) {
  const auth = await requireUser(req, SIGN_IN);
  if (!auth.ok) return auth.response;
  return run("GET areas", async () => {
    await connectToDB();
    const [areas, businesses] = await Promise.all([
      Project.find({ user: auth.userId, isTemporary: { $ne: true } }).sort({ createdAt: 1 }).select("name headerColor"),
      Business.find({ user: auth.userId }).sort({ createdAt: 1 }).select("name area"),
    ]);
    const byArea = new Map(businesses.filter((b) => b.area).map((b) => [b.area, b]));
    const areaIds = new Set(areas.map((a) => String(a._id)));
    return Response.json({
      areas: areas.map((area) => areaDto(area, byArea.get(String(area._id)) || null)),
      unlinked: businesses.filter((b) => !b.area || !areaIds.has(b.area)).map((b) => ({ id: String(b._id), name: b.name })),
    });
  });
}

// POST /api/business/areas  { name, businessId? }
// A new area (Planner project), linked to the business when one is named
// (which must not have an area yet).
export async function POST(req) {
  const auth = await requireUser(req, SIGN_IN);
  if (!auth.ok) return auth.response;
  const body = await validateJsonBody(req, z.object({ name: z.string().trim().min(1).max(120), businessId: objectId.optional() }));
  if (!body.ok) return body.response;
  return run("POST area", async () => {
    await connectToDB();
    const business = body.data.businessId ? await assertBusiness(auth.userId, body.data.businessId) : null;
    if (business?.area && (await Project.exists({ _id: business.area, user: auth.userId }))) throw apiError(409, `${business.name} already has an area.`);
    const area = await Project.create({ name: body.data.name, user: auth.userId, isTemporary: false });
    if (business) {
      business.area = String(area._id);
      await business.save();
    }
    return Response.json({ area: areaDto(area, business) }, { status: 201 });
  });
}
