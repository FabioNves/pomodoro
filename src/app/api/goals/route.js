import { requireUser } from "@/lib/sessionAuth";
import { connectToDB } from "@/lib/db";
import Goal from "@/models/Goal";
import Project from "@/models/Project";
import ProjectMilestone from "@/models/ProjectMilestone";
import { goalCreateSchema, goalUpdateSchema, idSchema } from "@/lib/goalSchema.mjs";
import { validateJsonBody, jsonError } from "@/utils/apiValidation";
import { z } from "zod";

export async function GET(req) {
  try {
    const auth = await requireUser(req, { feature: "planner" });
    if (!auth.ok) return auth.response;
    await connectToDB();
    return Response.json(await Goal.find({ user: auth.userId }).sort({ priority: 1, order: 1 }));
  } catch (e) { console.error(e); return jsonError(500, "Could not load goals"); }
}
async function write(req, method) {
  try {
    const auth = await requireUser(req, { feature: "planner" });
    if (!auth.ok) return auth.response;
    const body = await validateJsonBody(req, method === "POST" ? goalCreateSchema : method === "PATCH" ? goalUpdateSchema : z.object({ id: idSchema }));
    if (!body.ok) return body.response;
    await connectToDB();
    // A goal's area must be one of the user's own areas.
    if (body.data.area && !await Project.exists({ _id: body.data.area, user: auth.userId })) return jsonError(400, "Area not found");
    if (method === "POST") return Response.json(await Goal.create({ ...body.data, user: auth.userId }), { status: 201 });
    const { id, ...updates } = body.data;
    const filter = { _id: id, user: auth.userId };
    if (method === "DELETE") {
      if (!await Goal.findOneAndDelete(filter)) return jsonError(404, "Goal not found");
      // Projects that served it serve no goal now; they are kept.
      await ProjectMilestone.updateMany({ user: auth.userId, servesGoal: id }, { $set: { servesGoal: null } });
      return Response.json({ success: true });
    }
    const goal = await Goal.findOne(filter);
    if (!goal) return jsonError(404, "Goal not found");
    const validated = goalCreateSchema.safeParse({ ...goal.toObject(), ...updates });
    if (!validated.success) return jsonError(400, validated.error.issues[0]?.message || "Invalid goal");
    Object.assign(goal, validated.data);
    await goal.save();
    return Response.json(goal);
  } catch (e) { console.error(e); return jsonError(500, "Could not save goal"); }
}
export const POST = (req) => write(req, "POST");
export const PATCH = (req) => write(req, "PATCH");
export const DELETE = (req) => write(req, "DELETE");
