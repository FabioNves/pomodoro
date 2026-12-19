import mongoose from "mongoose";
import { z } from "zod";
import { connectToDB } from "@/lib/db";
import Task from "@/models/Task";
import ProjectMilestone from "@/models/ProjectMilestone";
import BusinessIdea from "@/models/BusinessIdea";
import BusinessWorkItem from "@/models/BusinessWorkItem";
import BusinessDependency from "@/models/BusinessDependency";
import { requireUser } from "@/lib/sessionAuth";
import { validateJsonBody } from "@/utils/apiValidation";
import { LIMITS } from "@/lib/business/phases";
import { planMove } from "@/lib/business/move";
import { SIGN_IN, objectId, run, apiError, assertBusiness, assertArea } from "@/lib/business/server";

// POST /api/business/move  { businessId }
// Moves the business's classic work items to the Planner: each one not
// moved yet becomes a Task of the business's area (an idea's items go into
// that idea's project, a milestone of the area), with its time, rush, link,
// status and the prerequisites between the moved items. Non-destructive and
// safe to repeat: the work items stay, marked movedTo, and are skipped next
// time. The mapping is planMove() in src/lib/business/move.js.
// → { moved, projects, skipped }
export async function POST(req) {
  const auth = await requireUser(req, SIGN_IN);
  if (!auth.ok) return auth.response;
  const body = await validateJsonBody(req, z.object({ businessId: objectId }));
  if (!body.ok) return body.response;

  return run("POST move business to the Planner", async () => {
    await connectToDB();
    const business = await assertBusiness(auth.userId, body.data.businessId);
    if (!business.area) throw apiError(409, `Link ${business.name} to an area (a Planner project) first.`, { code: "no_area" });
    const area = await assertArea(auth.userId, business.area);

    const [items, dependencies, ideas, lastTask] = await Promise.all([
      BusinessWorkItem.find({ user: auth.userId, business: business._id }).lean(),
      BusinessDependency.find({ user: auth.userId, business: business._id }).select("item dependsOn").lean(),
      BusinessIdea.find({ user: auth.userId, business: business._id, status: "planned" }).select("title notes kind project").lean(),
      Task.findOne({ user: auth.userId, project: area._id }).sort({ order: -1 }).select("order").lean(),
    ]);
    const plan = planMove({
      items: items.map((item) => ({ ...item, id: String(item._id) })),
      dependencies,
      ideas: ideas.map((idea) => ({ ...idea, id: String(idea._id) })),
      lastOrder: lastTask?.order ?? null,
      now: new Date(),
      quickHours: LIMITS.quickHours,
      quickTasks: LIMITS.quickTasks,
    });
    if (!plan.tasks.length) return Response.json({ moved: 0, projects: 0, skipped: plan.skipped });

    // One project (milestone) per planned idea: its own one if it still exists.
    const milestoneOf = new Map();
    const createdMilestones = [];
    const lastMilestone = await ProjectMilestone.findOne({ user: auth.userId, project: area._id }).sort({ order: -1 }).select("order").lean();
    let nextOrder = lastMilestone ? (lastMilestone.order ?? 0) + 1 : 0;
    for (const need of plan.projects) {
      const existing =
        need.existing && mongoose.isValidObjectId(need.existing)
          ? await ProjectMilestone.findOne({ _id: need.existing, user: auth.userId, project: area._id }).select("_id").lean()
          : null;
      if (existing) {
        milestoneOf.set(need.idea, existing._id);
        continue;
      }
      const milestone = await ProjectMilestone.create({
        name: need.name.slice(0, LIMITS.projectName),
        project: area._id,
        user: auth.userId,
        isTemporary: false,
        order: nextOrder++,
        kind: need.kind,
        goal: need.goal.slice(0, LIMITS.goal),
        idea: need.idea,
      });
      createdMilestones.push(milestone._id);
      milestoneOf.set(need.idea, milestone._id);
    }

    // Tasks first (ids made here, so a failure can take back exactly these),
    // then the prerequisites between them, then the work items are marked.
    const idOf = new Map(plan.tasks.map((task) => [task.key, new mongoose.Types.ObjectId()]));
    try {
      await Task.insertMany(
        plan.tasks.map((task) => ({
          _id: idOf.get(task.key),
          title: task.title,
          notes: task.notes,
          project: area._id,
          milestone: task.projectIdea ? milestoneOf.get(task.projectIdea) : null,
          topic: task.topic,
          estimate: task.estimate,
          crash: task.crash,
          link: task.link,
          completed: task.completed,
          startedAt: task.startedAt,
          idea: task.idea,
          movedFrom: task.from,
          order: task.order,
          user: auth.userId,
          isTemporary: false,
        })),
      );
    } catch (error) {
      await Task.deleteMany({ _id: { $in: [...idOf.values()] }, user: auth.userId });
      if (createdMilestones.length) await ProjectMilestone.deleteMany({ _id: { $in: createdMilestones }, user: auth.userId });
      throw error;
    }

    const edges = plan.tasks.filter((task) => task.waitsOn.length);
    if (edges.length) {
      await Task.bulkWrite(
        edges.map((task) => ({
          updateOne: { filter: { _id: idOf.get(task.key) }, update: { $set: { waitsOn: task.waitsOn.map((key) => idOf.get(key)) } } },
        })),
      );
    }
    await BusinessWorkItem.bulkWrite(
      plan.tasks.map((task) => ({
        updateOne: { filter: { _id: task.from, user: auth.userId, movedTo: null }, update: { $set: { movedTo: idOf.get(task.key) } } },
      })),
    );
    if (plan.projects.length) {
      await BusinessIdea.bulkWrite(
        plan.projects.map((need) => {
          const idea = ideas.find((i) => String(i._id) === need.idea);
          return {
            updateOne: {
              filter: { _id: need.idea, user: auth.userId },
              update: { $set: { area: String(area._id), project: String(milestoneOf.get(need.idea)), ...(idea?.kind ? {} : { kind: need.kind }) } },
            },
          };
        }),
      );
    }

    return Response.json({ moved: plan.tasks.length, projects: plan.projects.length, skipped: plan.skipped });
  });
}
