import mongoose from "mongoose";
import { z } from "zod";
import { connectToDB } from "@/lib/db";
import Business from "@/models/Business";
import BusinessIdea from "@/models/BusinessIdea";
import BusinessWorkItem from "@/models/BusinessWorkItem";
import ProjectMilestone from "@/models/ProjectMilestone";
import Task from "@/models/Task";
import { requireUser } from "@/lib/sessionAuth";
import { validateJsonBody } from "@/utils/apiValidation";
import { LIMITS } from "@/lib/business/phases";
import { activeIdeasOf, cleanTaskOrder, ideaKindOf } from "@/lib/business/engine";
import {
  SIGN_IN,
  objectId,
  ideaTasksInput,
  run,
  apiError,
  assertArea,
  assertBusiness,
  ideaDto,
  projectDto,
  taskDto,
  taskStatusOf,
  logActivity,
} from "@/lib/business/server";

// POST /api/business/ideas/plan  { id, areaId?, businessId?, tasks?, kind? }
// Turns an idea into a project (a ProjectMilestone) of an area (a Planner
// project) and its Planner tasks: one task per task of the idea's saved
// breakdown (or of `tasks` when sent), with their times and the tasks each
// waits on (`after`). An idea with no tasks becomes one task. `kind`
// "quick" or "project" defaults to the size (ideaKindOf).
//
// Give `areaId`, or `businessId` to use that business's area (409 when the
// business has no area yet).
//
// Refused with 409 { code: "wip_ideas", active } while LIMITS.wipIdeas
// planned projects still have open work (Planner tasks, or classic work
// items for ideas planned before): finish one, or put this one off. Quick
// jobs neither count nor are refused.
//
// → 201 { idea, project, tasks }
export async function POST(req) {
  const auth = await requireUser(req, SIGN_IN);
  if (!auth.ok) return auth.response;
  const body = await validateJsonBody(
    req,
    z
      .object({
        id: objectId,
        areaId: objectId.optional(),
        businessId: objectId.optional(),
        tasks: ideaTasksInput.optional(),
        kind: z.enum(["quick", "project"]).optional(),
      })
      .refine((value) => value.areaId || value.businessId, { message: "Choose an area" }),
  );
  if (!body.ok) return body.response;

  return run("POST plan idea", async () => {
    await connectToDB();
    const { id } = body.data;
    const idea = await BusinessIdea.findOne({ _id: id, user: auth.userId });
    if (!idea) throw apiError(404, "Idea not found");
    if (idea.status === "planned") throw apiError(409, "This idea is already planned.");

    let areaId = body.data.areaId || null;
    if (!areaId) {
      const business = await assertBusiness(auth.userId, body.data.businessId);
      if (!business.area) throw apiError(409, `${business.name} has no area yet. Link it to an area first.`, { code: "no_area" });
      areaId = business.area;
    }
    const area = await assertArea(auth.userId, areaId);
    // The business linked to the area, if any (for the idea and the log).
    const business = await Business.findOne({ user: auth.userId, area: String(area._id) });

    const source =
      body.data.tasks ??
      (idea.tasks || []).map((task) => ({
        title: task.title,
        phase: task.phase,
        area: task.area,
        estimate: task.estimate ? { optimistic: task.estimate.optimistic, likely: task.estimate.likely, pessimistic: task.estimate.pessimistic } : null,
        after: [...(task.after || [])],
      }));
    const kind = body.data.kind ?? ideaKindOf(source, { quickHours: LIMITS.quickHours, quickTasks: LIMITS.quickTasks });

    // The work-in-progress limit for ideas (projects only).
    const planned = kind === "quick" ? [] : await BusinessIdea.find({ user: auth.userId, status: "planned" }).select("title status kind");
    if (planned.length) {
      const ids = planned.map((p) => p._id);
      const [plannedItems, plannedTasks] = await Promise.all([
        BusinessWorkItem.find({ user: auth.userId, idea: { $in: ids }, movedTo: null }).select("idea status"),
        Task.find({ user: auth.userId, idea: { $in: ids.map(String) } }).select("idea completed startedAt"),
      ]);
      const active = activeIdeasOf(
        planned.map((p) => ({ id: String(p._id), title: p.title, status: p.status, kind: p.kind })),
        [
          ...plannedItems.map((item) => ({ idea: String(item.idea), status: item.status })),
          ...plannedTasks.map((task) => ({ idea: String(task.idea), status: taskStatusOf(task) })),
        ],
      );
      if (active.length >= LIMITS.wipIdeas) {
        throw apiError(
          409,
          `${active.length} planned ideas still have open work: ${active.map((a) => `"${a.title}"`).join(" and ")}. Finish one first, or put this one off.`,
          { code: "wip_ideas", active: active.map((a) => ({ id: a.id, title: a.title })) },
        );
      }
    }

    const tasks = cleanTaskOrder(source.length ? source : [{ title: idea.title, phase: "build", area: "", estimate: null, after: [] }]);

    const [lastProject, lastTask] = await Promise.all([
      ProjectMilestone.findOne({ user: auth.userId, project: area._id }).sort({ order: -1 }).select("order"),
      Task.findOne({ user: auth.userId, project: area._id }).sort({ order: -1 }).select("order"),
    ]);
    const milestone = await ProjectMilestone.create({
      name: idea.title.slice(0, LIMITS.projectName),
      project: area._id,
      user: auth.userId,
      isTemporary: false,
      order: lastProject ? (lastProject.order ?? 0) + 1 : 0,
      kind,
      goal: idea.notes ? idea.notes.slice(0, LIMITS.goal) : "",
      idea: String(idea._id),
    });

    // Ids first, so each task can name the ones it waits on.
    const taskIds = tasks.map(() => new mongoose.Types.ObjectId());
    const firstOrder = lastTask ? (lastTask.order ?? 0) + 1 : 0;
    const docs = tasks.map((task, index) => ({
      _id: taskIds[index],
      title: task.title,
      project: area._id,
      milestone: milestone._id,
      estimate: task.estimate || null,
      waitsOn: task.after.map((before) => taskIds[before]),
      idea: String(idea._id),
      user: auth.userId,
      isTemporary: false,
      order: firstOrder + index,
    }));
    let created;
    try {
      created = await Task.insertMany(docs);
    } catch (error) {
      // No empty project, or half of its tasks, left behind.
      await Promise.allSettled([Task.deleteMany({ _id: { $in: taskIds } }), ProjectMilestone.deleteOne({ _id: milestone._id })]);
      throw error;
    }

    idea.status = "planned";
    idea.kind = kind;
    idea.area = String(area._id);
    idea.project = String(milestone._id);
    idea.business = business ? business._id : null;
    idea.plannedAt = new Date();
    idea.revisitOn = null;
    try {
      await idea.save();
    } catch (error) {
      await Promise.allSettled([Task.deleteMany({ _id: { $in: taskIds } }), ProjectMilestone.deleteOne({ _id: milestone._id })]);
      throw error;
    }

    if (business) {
      await logActivity(business, [
        {
          type: "idea_planned",
          title: `Planned "${idea.title}" as a ${kind === "quick" ? "quick job" : "project"} of ${created.length} task${created.length === 1 ? "" : "s"} in ${area.name}`,
        },
      ]);
    }
    return Response.json(
      { idea: { ...ideaDto(idea), area: idea.area, project: idea.project }, project: projectDto(milestone), tasks: created.map(taskDto) },
      { status: 201 },
    );
  });
}
