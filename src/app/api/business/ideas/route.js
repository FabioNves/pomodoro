import { z } from "zod";
import { connectToDB } from "@/lib/db";
import Business from "@/models/Business";
import BusinessIdea from "@/models/BusinessIdea";
import BusinessWorkItem from "@/models/BusinessWorkItem";
import Project from "@/models/Project";
import Task from "@/models/Task";
import { requireUser } from "@/lib/sessionAuth";
import { validateJsonBody } from "@/utils/apiValidation";
import { LIMITS } from "@/lib/business/phases";
import { cleanTaskOrder } from "@/lib/business/engine";
import {
  SIGN_IN,
  objectId,
  itemTitle,
  ideaTasksInput,
  run,
  apiError,
  assertArea,
  assertBusiness,
  ideaDto,
  taskStatusOf,
  underWayFor,
} from "@/lib/business/server";

// Ideas, kept in the Inbox of their area (the area page; useAreaIdeas in
// src/components/areas). Written down there or on the Capture page and
// decided later: started as a project of the area (./plan), put off
// (revisitOn) or dropped. One reply holds the ideas, the work planned from
// them (Planner tasks, and classic work items for ideas planned before the
// move: the work-in-progress limit counts them), what is under way now and
// the areas (with the business linked to each, if any).
//
// GET → { ideas, items: [{ id, idea, title, status, estimate, source }],
//         inProgress: [{ id, title, kind }], areas: [{ id, name, business }],
//         businesses: [{ id, name, area }], limits }

// ideaDto plus where it is planned (area and project); see server.js.
const ideaOut = (idea) => ({ ...ideaDto(idea), area: idea.area || null, project: idea.project || null });

// Sets the idea's area, and its business to the one linked to that area.
async function setArea(userId, idea, areaId) {
  if (!areaId) {
    idea.area = null;
    return;
  }
  const area = await assertArea(userId, areaId);
  idea.area = String(area._id);
  const linked = await Business.findOne({ user: userId, area: idea.area }).select("_id");
  idea.business = linked ? linked._id : null;
}

const dateText = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Use a YYYY-MM-DD date");
const notesText = z.string().max(LIMITS.notes);

// GET /api/business/ideas
export async function GET(req) {
  const auth = await requireUser(req, SIGN_IN);
  if (!auth.ok) return auth.response;

  return run("GET ideas", async () => {
    await connectToDB();
    const [ideas, businesses, areas, inProgress] = await Promise.all([
      BusinessIdea.find({ user: auth.userId }).sort({ createdAt: -1 }).limit(LIMITS.ideas),
      Business.find({ user: auth.userId }).sort({ createdAt: 1 }).select("name area"),
      Project.find({ user: auth.userId, isTemporary: { $ne: true } }).sort({ createdAt: 1 }).select("name"),
      underWayFor(auth.userId, { limit: 50 }),
    ]);
    const planned = ideas.filter((idea) => idea.status === "planned").map((idea) => idea._id);
    const [items, tasks] = planned.length
      ? await Promise.all([
          BusinessWorkItem.find({ user: auth.userId, idea: { $in: planned }, movedTo: null }).select("idea status estimate title"),
          Task.find({ user: auth.userId, idea: { $in: planned.map(String) } }).select("idea title completed startedAt estimate"),
        ])
      : [[], []];
    const estimateOf = (e) => (e ? { optimistic: e.optimistic, likely: e.likely, pessimistic: e.pessimistic } : null);
    const businessByArea = new Map();
    for (const b of businesses) if (b.area && !businessByArea.has(b.area)) businessByArea.set(b.area, b);
    return Response.json({
      ideas: ideas.map(ideaOut),
      items: [
        ...items.map((item) => ({
          id: String(item._id),
          idea: String(item.idea),
          title: item.title,
          status: item.status,
          estimate: estimateOf(item.estimate),
          source: "item",
        })),
        ...tasks.map((task) => ({
          id: String(task._id),
          idea: String(task.idea),
          title: task.title,
          status: taskStatusOf(task),
          estimate: estimateOf(task.estimate),
          source: "task",
        })),
      ],
      inProgress,
      areas: areas.map((a) => {
        const b = businessByArea.get(String(a._id));
        return { id: String(a._id), name: a.name, business: b ? { id: String(b._id), name: b.name } : null };
      }),
      businesses: businesses.map((b) => ({ id: String(b._id), name: b.name, area: b.area || null })),
      limits: { wipItems: LIMITS.wipItems, wipIdeas: LIMITS.wipIdeas },
    });
  });
}

// POST /api/business/ideas  { title, notes?, business?, area?, tasks?, revisitOn?, source? }
// `area` (a Planner project id) also sets `business` to the area's linked business.
export async function POST(req) {
  const auth = await requireUser(req, SIGN_IN);
  if (!auth.ok) return auth.response;
  const body = await validateJsonBody(
    req,
    z.object({
      title: itemTitle,
      notes: notesText.optional(),
      business: objectId.nullable().optional(),
      area: objectId.nullable().optional(),
      tasks: ideaTasksInput.optional(),
      revisitOn: dateText.nullable().optional(),
      source: z.enum(["inbox", "capture"]).optional(),
    }),
  );
  if (!body.ok) return body.response;

  return run("POST idea", async () => {
    await connectToDB();
    const { title, notes = "", business = null, area = null, tasks = [], revisitOn = null, source = "inbox" } = body.data;
    const count = await BusinessIdea.countDocuments({ user: auth.userId, status: "inbox" });
    if (count >= LIMITS.ideas) throw apiError(400, `The inbox holds up to ${LIMITS.ideas} ideas. Decide a few first.`);
    if (business) await assertBusiness(auth.userId, business);
    const idea = new BusinessIdea({
      user: auth.userId,
      title,
      notes,
      business,
      tasks: cleanTaskOrder(tasks),
      revisitOn,
      source,
    });
    if (area) await setArea(auth.userId, idea, area);
    await idea.save();
    return Response.json({ idea: ideaOut(idea) }, { status: 201 });
  });
}

// PATCH /api/business/ideas  { id, title?, notes?, business?, area?, tasks?, status?, revisitOn? }
// status may go back to "inbox" or to "dropped"; "planned" is set by ./plan.
export async function PATCH(req) {
  const auth = await requireUser(req, SIGN_IN);
  if (!auth.ok) return auth.response;
  const body = await validateJsonBody(
    req,
    z.object({
      id: objectId,
      title: itemTitle.optional(),
      notes: notesText.optional(),
      business: objectId.nullable().optional(),
      area: objectId.nullable().optional(),
      tasks: ideaTasksInput.optional(),
      status: z.enum(["inbox", "dropped"]).optional(),
      revisitOn: dateText.nullable().optional(),
    }),
  );
  if (!body.ok) return body.response;

  return run("PATCH idea", async () => {
    await connectToDB();
    const { id, title, notes, business, area, tasks, status, revisitOn } = body.data;
    const idea = await BusinessIdea.findOne({ _id: id, user: auth.userId });
    if (!idea) throw apiError(404, "Idea not found");
    if (status && idea.status === "planned") {
      throw apiError(409, "This idea is already planned. Change its tasks in its project instead.");
    }
    if (title !== undefined) idea.title = title;
    if (notes !== undefined) idea.notes = notes;
    if (business !== undefined) {
      if (business) await assertBusiness(auth.userId, business);
      idea.business = business;
    }
    if (area !== undefined && idea.status !== "planned") await setArea(auth.userId, idea, area);
    if (tasks !== undefined) idea.tasks = cleanTaskOrder(tasks);
    if (status !== undefined) {
      idea.status = status;
      idea.droppedAt = status === "dropped" ? new Date() : null;
    }
    if (revisitOn !== undefined) idea.revisitOn = revisitOn;
    await idea.save();
    return Response.json({ idea: ideaOut(idea) });
  });
}

// DELETE /api/business/ideas  { id }
// Work already planned from the idea (tasks, work items) stays; it only loses the link.
export async function DELETE(req) {
  const auth = await requireUser(req, SIGN_IN);
  if (!auth.ok) return auth.response;
  const body = await validateJsonBody(req, z.object({ id: objectId }));
  if (!body.ok) return body.response;

  return run("DELETE idea", async () => {
    await connectToDB();
    const idea = await BusinessIdea.findOneAndDelete({ _id: body.data.id, user: auth.userId });
    if (!idea) throw apiError(404, "Idea not found");
    await Promise.all([
      BusinessWorkItem.updateMany({ user: auth.userId, idea: idea._id }, { $set: { idea: null } }),
      Task.updateMany({ user: auth.userId, idea: String(idea._id) }, { $set: { idea: null } }),
    ]);
    return Response.json({ deletedId: String(idea._id) });
  });
}
