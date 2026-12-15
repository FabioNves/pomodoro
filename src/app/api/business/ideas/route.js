import { z } from "zod";
import { connectToDB } from "@/lib/db";
import Business from "@/models/Business";
import BusinessIdea from "@/models/BusinessIdea";
import BusinessWorkItem from "@/models/BusinessWorkItem";
import { requireUser } from "@/lib/sessionAuth";
import { validateJsonBody } from "@/utils/apiValidation";
import { LIMITS } from "@/lib/business/phases";
import { cleanTaskOrder } from "@/lib/business/engine";
import { SIGN_IN, objectId, itemTitle, ideaTasksInput, run, apiError, assertBusiness, ideaDto } from "@/lib/business/server";

// The ideas inbox. Ideas are written down here (or on the Capture page) and
// decided later: planned into a business (./plan), put off (revisitOn) or
// dropped. Everything the inbox screen needs comes in one reply: the ideas,
// the work items planned from them, what is in progress now and the user's
// businesses to plan into.

const dateText = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Use a YYYY-MM-DD date");
const notesText = z.string().max(LIMITS.notes);

// GET /api/business/ideas
export async function GET(req) {
  const auth = await requireUser(req, SIGN_IN);
  if (!auth.ok) return auth.response;

  return run("GET ideas", async () => {
    await connectToDB();
    const [ideas, businesses, inProgress] = await Promise.all([
      BusinessIdea.find({ user: auth.userId }).sort({ createdAt: -1 }).limit(LIMITS.ideas),
      Business.find({ user: auth.userId }).sort({ createdAt: 1 }).select("name"),
      BusinessWorkItem.find({ user: auth.userId, status: "in_progress" }).select("title business phaseKey").limit(50),
    ]);
    const planned = ideas.filter((idea) => idea.status === "planned").map((idea) => idea._id);
    const items = planned.length
      ? await BusinessWorkItem.find({ user: auth.userId, idea: { $in: planned } }).select("idea status estimate title business phaseKey")
      : [];
    return Response.json({
      ideas: ideas.map(ideaDto),
      items: items.map((item) => ({
        id: String(item._id),
        idea: String(item.idea),
        title: item.title,
        status: item.status,
        estimate: item.estimate ? { optimistic: item.estimate.optimistic, likely: item.estimate.likely, pessimistic: item.estimate.pessimistic } : null,
        business: String(item.business),
        phase: item.phaseKey,
      })),
      inProgress: inProgress.map((item) => ({ id: String(item._id), title: item.title, business: String(item.business), phase: item.phaseKey })),
      businesses: businesses.map((b) => ({ id: String(b._id), name: b.name })),
      limits: { wipItems: LIMITS.wipItems, wipIdeas: LIMITS.wipIdeas },
    });
  });
}

// POST /api/business/ideas  { title, notes?, business?, tasks?, source? }
export async function POST(req) {
  const auth = await requireUser(req, SIGN_IN);
  if (!auth.ok) return auth.response;
  const body = await validateJsonBody(
    req,
    z.object({
      title: itemTitle,
      notes: notesText.optional(),
      business: objectId.nullable().optional(),
      tasks: ideaTasksInput.optional(),
      source: z.enum(["inbox", "capture"]).optional(),
    }),
  );
  if (!body.ok) return body.response;

  return run("POST idea", async () => {
    await connectToDB();
    const { title, notes = "", business = null, tasks = [], source = "inbox" } = body.data;
    const count = await BusinessIdea.countDocuments({ user: auth.userId, status: "inbox" });
    if (count >= LIMITS.ideas) throw apiError(400, `The inbox holds up to ${LIMITS.ideas} ideas. Decide a few first.`);
    if (business) await assertBusiness(auth.userId, business);
    const idea = await BusinessIdea.create({
      user: auth.userId,
      title,
      notes,
      business,
      tasks: cleanTaskOrder(tasks),
      source,
    });
    return Response.json({ idea: ideaDto(idea) }, { status: 201 });
  });
}

// PATCH /api/business/ideas  { id, title?, notes?, business?, tasks?, status?, revisitOn? }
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
      tasks: ideaTasksInput.optional(),
      status: z.enum(["inbox", "dropped"]).optional(),
      revisitOn: dateText.nullable().optional(),
    }),
  );
  if (!body.ok) return body.response;

  return run("PATCH idea", async () => {
    await connectToDB();
    const { id, title, notes, business, tasks, status, revisitOn } = body.data;
    const idea = await BusinessIdea.findOne({ _id: id, user: auth.userId });
    if (!idea) throw apiError(404, "Idea not found");
    if (status && idea.status === "planned") {
      throw apiError(409, "This idea is already planned. Change its work items in the business instead.");
    }
    if (title !== undefined) idea.title = title;
    if (notes !== undefined) idea.notes = notes;
    if (business !== undefined) {
      if (business) await assertBusiness(auth.userId, business);
      idea.business = business;
    }
    if (tasks !== undefined) idea.tasks = cleanTaskOrder(tasks);
    if (status !== undefined) {
      idea.status = status;
      idea.droppedAt = status === "dropped" ? new Date() : null;
    }
    if (revisitOn !== undefined) idea.revisitOn = revisitOn;
    await idea.save();
    return Response.json({ idea: ideaDto(idea) });
  });
}

// DELETE /api/business/ideas  { id }
// Work items already planned from the idea stay; they only lose the link.
export async function DELETE(req) {
  const auth = await requireUser(req, SIGN_IN);
  if (!auth.ok) return auth.response;
  const body = await validateJsonBody(req, z.object({ id: objectId }));
  if (!body.ok) return body.response;

  return run("DELETE idea", async () => {
    await connectToDB();
    const idea = await BusinessIdea.findOneAndDelete({ _id: body.data.id, user: auth.userId });
    if (!idea) throw apiError(404, "Idea not found");
    await BusinessWorkItem.updateMany({ user: auth.userId, idea: idea._id }, { $set: { idea: null } });
    return Response.json({ deletedId: String(idea._id) });
  });
}
