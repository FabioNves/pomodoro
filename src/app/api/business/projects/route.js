import { z } from "zod";
import { connectToDB } from "@/lib/db";
import ProjectMilestone from "@/models/ProjectMilestone";
import Task from "@/models/Task";
import Business from "@/models/Business";
import BusinessWorkItem from "@/models/BusinessWorkItem";
import { requireUser } from "@/lib/sessionAuth";
import { validateJsonBody, validateSearchParams } from "@/utils/apiValidation";
import { LIMITS } from "@/lib/business/phases";
import {
  SIGN_IN,
  objectId,
  dayInput,
  run,
  apiError,
  assertArea,
  assertMilestone,
  areaDto,
  businessDto,
  projectDto,
  taskDto,
  minutesByProject,
} from "@/lib/business/server";

// The projects of an area (Business page v2). A project is a milestone of
// a Planner project (the area); its tasks are the area's Planner tasks with
// `milestone` set. The Planner shows the same milestones and tasks.

const projectName = z.string().trim().min(1, "Give the project a name").max(LIMITS.projectName);
const goalText = z.string().trim().max(LIMITS.goal);
const kindInput = z.enum(["project", "quick"]);
const toDate = (day) => (day ? new Date(`${day}T00:00:00.000Z`) : null);

// GET /api/business/projects?area=id
// → { area, business (linked, or null), projects, tasks (every task of the
//     area), legacy (classic work items of the business not moved yet) }
export async function GET(req) {
  const auth = await requireUser(req, SIGN_IN);
  if (!auth.ok) return auth.response;
  const query = validateSearchParams(req, z.object({ area: objectId }));
  if (!query.ok) return query.response;

  return run("GET area projects", async () => {
    await connectToDB();
    const area = await assertArea(auth.userId, query.data.area);
    const [milestones, tasks, business] = await Promise.all([
      ProjectMilestone.find({ user: auth.userId, project: area._id }).sort({ order: 1, createdAt: 1 }),
      Task.find({ user: auth.userId, project: area._id }).sort({ order: 1, createdAt: 1 }),
      Business.findOne({ user: auth.userId, area: String(area._id) }),
    ]);
    const minutes = await minutesByProject(auth.userId, area, tasks);
    const legacy = business ? await BusinessWorkItem.countDocuments({ user: auth.userId, business: business._id, movedTo: null }) : 0;
    return Response.json({
      area: areaDto(area, business),
      business: business ? businessDto(business) : null,
      projects: milestones.map((m) => projectDto(m, Math.round(minutes.get(String(m._id)) || 0))),
      tasks: tasks.map(taskDto),
      legacy,
    });
  });
}

// POST /api/business/projects  { areaId, name, goal?, kind?, endDate? }
export async function POST(req) {
  const auth = await requireUser(req, SIGN_IN);
  if (!auth.ok) return auth.response;
  const body = await validateJsonBody(
    req,
    z.object({ areaId: objectId, name: projectName, goal: goalText.optional(), kind: kindInput.optional(), endDate: dayInput.optional() }),
  );
  if (!body.ok) return body.response;

  return run("POST area project", async () => {
    await connectToDB();
    const area = await assertArea(auth.userId, body.data.areaId);
    const last = await ProjectMilestone.findOne({ user: auth.userId, project: area._id }).sort({ order: -1 }).select("order");
    const milestone = await ProjectMilestone.create({
      name: body.data.name,
      project: area._id,
      user: auth.userId,
      isTemporary: false,
      order: last ? (last.order ?? 0) + 1 : 0,
      kind: body.data.kind || "project",
      goal: body.data.goal || "",
      endDate: toDate(body.data.endDate),
    });
    return Response.json({ project: projectDto(milestone) }, { status: 201 });
  });
}

// PATCH /api/business/projects  { id, name?, goal?, kind?, startDate?, endDate? }
// endDate is the project's "done by" date (the milestone's due date).
export async function PATCH(req) {
  const auth = await requireUser(req, SIGN_IN);
  if (!auth.ok) return auth.response;
  const body = await validateJsonBody(
    req,
    z.object({
      id: objectId,
      name: projectName.optional(),
      goal: goalText.optional(),
      kind: kindInput.optional(),
      startDate: dayInput.optional(),
      endDate: dayInput.optional(),
    }),
  );
  if (!body.ok) return body.response;

  return run("PATCH area project", async () => {
    await connectToDB();
    const { id, name, goal, kind, startDate, endDate } = body.data;
    const milestone = await assertMilestone(auth.userId, id);
    if (name !== undefined) milestone.name = name;
    if (goal !== undefined) milestone.goal = goal;
    if (kind !== undefined) milestone.kind = kind;
    if (startDate !== undefined) milestone.startDate = toDate(startDate);
    if (endDate !== undefined) milestone.endDate = toDate(endDate);
    if (milestone.startDate && milestone.endDate && milestone.endDate < milestone.startDate) throw apiError(400, "The end is before the start.");
    await milestone.save();
    return Response.json({ project: projectDto(milestone) });
  });
}
