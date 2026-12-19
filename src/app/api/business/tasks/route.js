import { z } from "zod";
import { connectToDB } from "@/lib/db";
import Task from "@/models/Task";
import { requireUser } from "@/lib/sessionAuth";
import { validateJsonBody } from "@/utils/apiValidation";
import { LIMITS } from "@/lib/business/phases";
import { TOPICS } from "@/lib/business/topics";
import { buildGraph, canStartMore, wouldCreateCycle } from "@/lib/business/engine";
import {
  SIGN_IN,
  objectId,
  itemTitle,
  estimateInput,
  crashInput,
  linkInput,
  run,
  apiError,
  assertArea,
  assertMilestone,
  taskDto,
  taskStatusOf,
  underWayFor,
} from "@/lib/business/server";

// Planner tasks as Operations plans them (Business page v2, the Plan): a
// task of an area, optionally of one of its projects, with a time, the
// tasks it waits on, and a status (in progress = started). The Planner's
// own task routes keep working on the same documents.

const topicInput = z.enum(TOPICS.map((t) => t.key)).nullable();
const statusInput = z.enum(["not_started", "in_progress", "completed"]);

async function assertTask(userId, id) {
  const task = await Task.findOne({ _id: id, user: userId });
  if (!task) throw apiError(404, "Task not found");
  return task;
}

/** The tasks of the same area this one waits on, checked: no self, no loop. */
async function checkedWaitsOn(userId, task, ids) {
  const wanted = [...new Set(ids.map(String))].filter((id) => id !== String(task._id));
  if (wanted.length > LIMITS.dependenciesPerItem) throw apiError(400, `A task can wait on at most ${LIMITS.dependenciesPerItem} others.`);
  if (!wanted.length) return [];
  const areaTasks = await Task.find({ user: userId, project: task.project }).select("waitsOn");
  const inArea = new Set(areaTasks.map((t) => String(t._id)));
  if (wanted.some((id) => !inArea.has(id))) throw apiError(400, "A task can only wait on tasks of the same area.");
  const edges = areaTasks
    .filter((t) => String(t._id) !== String(task._id))
    .flatMap((t) => (t.waitsOn || []).map((d) => ({ item: String(t._id), dependsOn: String(d) })));
  const nodes = areaTasks.map((t) => ({ id: String(t._id) }));
  for (const id of wanted) {
    if (wouldCreateCycle(String(task._id), id, buildGraph(nodes, edges))) throw apiError(409, "That would make the tasks wait on each other in a loop.");
    edges.push({ item: String(task._id), dependsOn: id });
  }
  return wanted;
}

/** 409 { code: "blocked", blockers } while a task it waits on is not completed. */
async function assertNotBlocked(userId, task) {
  if (!task.waitsOn?.length) return;
  const open = await Task.find({ _id: { $in: task.waitsOn }, user: userId, completed: false }).select("title");
  if (open.length) {
    throw apiError(409, `Waits on: ${open.map((t) => t.title).join(", ")}`, {
      code: "blocked",
      blockers: open.map((t) => ({ id: String(t._id), title: t.title })),
    });
  }
}

// POST /api/business/tasks  { areaId, title, projectId?, topic?, estimate?, waitsOn?: [id], idea? }
export async function POST(req) {
  const auth = await requireUser(req, SIGN_IN);
  if (!auth.ok) return auth.response;
  const body = await validateJsonBody(
    req,
    z.object({
      areaId: objectId,
      title: itemTitle,
      projectId: objectId.optional(),
      topic: topicInput.optional(),
      estimate: estimateInput.optional(),
      waitsOn: z.array(objectId).max(LIMITS.dependenciesPerItem).optional(),
      idea: objectId.optional(),
    }),
  );
  if (!body.ok) return body.response;

  return run("POST planning task", async () => {
    await connectToDB();
    const { areaId, title, projectId, topic = null, estimate = null, waitsOn = [], idea } = body.data;
    const area = await assertArea(auth.userId, areaId);
    if (projectId) {
      const milestone = await assertMilestone(auth.userId, projectId);
      if (String(milestone.project) !== String(area._id)) throw apiError(400, "That project is in another area.");
    }
    const last = await Task.findOne({ user: auth.userId, project: area._id }).sort({ order: -1 }).select("order");
    const task = new Task({
      title,
      project: area._id,
      milestone: projectId || null,
      topic,
      estimate,
      idea: idea || null,
      user: auth.userId,
      isTemporary: false,
      order: last ? (last.order ?? 0) + 1 : 0,
    });
    task.waitsOn = await checkedWaitsOn(auth.userId, task, waitsOn);
    await task.save();
    return Response.json({ task: taskDto(task) }, { status: 201 });
  });
}

// PATCH /api/business/tasks  { id, title?, notes?, status?, estimate?, crash?, link?, topic?, projectId?, waitsOn? }
// Starting or completing is refused with 409 { code: "blocked" } while a
// task it waits on is open, and starting with 409 { code: "wip" } while
// LIMITS.wipItems things are already under way.
export async function PATCH(req) {
  const auth = await requireUser(req, SIGN_IN);
  if (!auth.ok) return auth.response;
  const body = await validateJsonBody(
    req,
    z.object({
      id: objectId,
      title: itemTitle.optional(),
      notes: z.string().max(LIMITS.notes).optional(),
      status: statusInput.optional(),
      estimate: estimateInput.optional(),
      crash: crashInput.optional(),
      link: linkInput.optional(),
      topic: topicInput.optional(),
      projectId: objectId.nullable().optional(),
      waitsOn: z.array(objectId).max(LIMITS.dependenciesPerItem).optional(),
    }),
  );
  if (!body.ok) return body.response;

  return run("PATCH planning task", async () => {
    await connectToDB();
    const { id, title, notes, status, estimate, crash, link, topic, projectId, waitsOn } = body.data;
    const task = await assertTask(auth.userId, id);
    if (waitsOn !== undefined) task.waitsOn = await checkedWaitsOn(auth.userId, task, waitsOn);
    if (status !== undefined && status !== taskStatusOf(task)) {
      if (status !== "not_started") await assertNotBlocked(auth.userId, task);
      if (status === "in_progress") {
        const underWay = await underWayFor(auth.userId, { exceptTask: task._id, limit: LIMITS.wipItems + 5 });
        if (!canStartMore(underWay, LIMITS.wipItems)) {
          throw apiError(409, `${underWay.length} things are already in progress: ${underWay.map((w) => w.title).join(", ")}. Finish or pause one first.`, {
            code: "wip",
            inProgress: underWay,
          });
        }
      }
      task.completed = status === "completed";
      task.startedAt = status === "not_started" ? null : task.startedAt || new Date();
    }
    if (projectId !== undefined) {
      if (projectId) {
        const milestone = await assertMilestone(auth.userId, projectId);
        if (String(milestone.project) !== String(task.project)) throw apiError(400, "That project is in another area.");
      }
      task.milestone = projectId;
    }
    if (title !== undefined) task.title = title;
    if (notes !== undefined) task.notes = notes;
    if (estimate !== undefined) task.estimate = estimate;
    if (crash !== undefined) task.crash = crash;
    if (link !== undefined) task.link = link;
    if (topic !== undefined) task.topic = topic;
    await task.save();
    return Response.json({ task: taskDto(task) });
  });
}

// DELETE /api/business/tasks  { id }  (tasks waiting on it stop waiting)
export async function DELETE(req) {
  const auth = await requireUser(req, SIGN_IN);
  if (!auth.ok) return auth.response;
  const body = await validateJsonBody(req, z.object({ id: objectId }));
  if (!body.ok) return body.response;
  return run("DELETE planning task", async () => {
    await connectToDB();
    const task = await assertTask(auth.userId, body.data.id);
    await Task.updateMany({ user: auth.userId, waitsOn: task._id }, { $pull: { waitsOn: task._id } });
    await Task.deleteMany({ user: auth.userId, parentTask: task._id });
    await task.deleteOne();
    return Response.json({ ok: true });
  });
}
