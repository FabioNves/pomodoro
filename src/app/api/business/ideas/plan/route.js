import { z } from "zod";
import { connectToDB } from "@/lib/db";
import BusinessIdea from "@/models/BusinessIdea";
import BusinessPhase from "@/models/BusinessPhase";
import BusinessWorkItem from "@/models/BusinessWorkItem";
import BusinessDependency from "@/models/BusinessDependency";
import { requireUser } from "@/lib/sessionAuth";
import { validateJsonBody } from "@/utils/apiValidation";
import { LIMITS, PHASES, phaseMeta } from "@/lib/business/phases";
import { activeIdeasOf, cleanTaskOrder } from "@/lib/business/engine";
import { SIGN_IN, objectId, ideaTasksInput, run, apiError, assertBusiness, ideaDto, itemDto, dependencyDto, logActivity } from "@/lib/business/server";

// POST /api/business/ideas/plan  { id, businessId, tasks? }
// Turns an idea into work items of a business: one per task (the idea's
// saved breakdown unless `tasks` is sent), with their estimates and the
// prerequisites between them. An idea with no tasks becomes one work item.
//
// Refused with 409 { code: "wip_ideas", active } while LIMITS.wipIdeas
// planned ideas still have open work: finish one, or put this one off.
export async function POST(req) {
  const auth = await requireUser(req, SIGN_IN);
  if (!auth.ok) return auth.response;
  const body = await validateJsonBody(
    req,
    z.object({ id: objectId, businessId: objectId, tasks: ideaTasksInput.optional() }),
  );
  if (!body.ok) return body.response;

  return run("POST plan idea", async () => {
    await connectToDB();
    const { id, businessId } = body.data;
    const idea = await BusinessIdea.findOne({ _id: id, user: auth.userId });
    if (!idea) throw apiError(404, "Idea not found");
    if (idea.status === "planned") throw apiError(409, "This idea is already planned.");
    const business = await assertBusiness(auth.userId, businessId);

    // The work-in-progress limit for ideas.
    const planned = await BusinessIdea.find({ user: auth.userId, status: "planned" }).select("title status");
    if (planned.length) {
      const plannedItems = await BusinessWorkItem.find({ user: auth.userId, idea: { $in: planned.map((p) => p._id) } }).select("idea status");
      const active = activeIdeasOf(
        planned.map((p) => ({ id: String(p._id), title: p.title, status: p.status })),
        plannedItems.map((item) => ({ idea: String(item.idea), status: item.status })),
      );
      if (active.length >= LIMITS.wipIdeas) {
        throw apiError(
          409,
          `${active.length} planned ideas still have open work: ${active.map((a) => `"${a.title}"`).join(" and ")}. Finish one first, or put this one off.`,
          { code: "wip_ideas", active: active.map((a) => ({ id: a.id, title: a.title })) },
        );
      }
    }

    const source = body.data.tasks ?? (idea.tasks || []).map((task) => ({
      title: task.title,
      phase: task.phase,
      area: task.area,
      estimate: task.estimate ? { optimistic: task.estimate.optimistic, likely: task.estimate.likely, pessimistic: task.estimate.pessimistic } : null,
      after: [...(task.after || [])],
    }));
    const tasks = cleanTaskOrder(source.length ? source : [{ title: idea.title, phase: "build", area: "", estimate: null, after: [] }]);

    const [count, phaseDocs] = await Promise.all([
      BusinessWorkItem.countDocuments({ business: business._id }),
      BusinessPhase.find({ business: business._id }).select("key"),
    ]);
    if (count + tasks.length > LIMITS.items) throw apiError(400, `A business can hold up to ${LIMITS.items} work items.`);
    const phaseIdByKey = new Map(phaseDocs.map((phase) => [phase.key, phase._id]));

    // Each new item goes after the last one in its phase.
    const nextOrderByPhase = new Map();
    for (const phase of PHASES) {
      const last = await BusinessWorkItem.findOne({ business: business._id, phaseKey: phase.key }).sort({ order: -1 }).select("order");
      nextOrderByPhase.set(phase.key, last ? (last.order ?? 0) + 1 : 0);
    }

    const docs = tasks.map((task) => {
      const phase = phaseIdByKey.has(task.phase) ? task.phase : "build";
      const order = nextOrderByPhase.get(phase);
      nextOrderByPhase.set(phase, order + 1);
      return {
        user: auth.userId,
        business: business._id,
        phase: phaseIdByKey.get(phase),
        phaseKey: phase,
        area: task.area || phaseMeta(phase)?.areas?.[0]?.label || "General",
        title: task.title,
        description: "",
        estimate: task.estimate || null,
        idea: idea._id,
        order,
      };
    });
    if (docs.some((doc) => !doc.phase)) throw apiError(400, "This business is missing a phase");

    const created = await BusinessWorkItem.insertMany(docs);
    const edges = tasks.flatMap((task, index) =>
      task.after.map((before) => ({
        user: auth.userId,
        business: business._id,
        item: created[index]._id,
        dependsOn: created[before]._id,
      })),
    );
    const dependencies = edges.length ? await BusinessDependency.insertMany(edges) : [];

    idea.status = "planned";
    idea.business = business._id;
    idea.plannedAt = new Date();
    idea.revisitOn = null;
    await idea.save();

    const activity = await logActivity(business, [
      { type: "idea_planned", title: `Planned "${idea.title}" as ${created.length} work item${created.length === 1 ? "" : "s"}` },
    ]);
    return Response.json(
      { idea: ideaDto(idea), items: created.map(itemDto), dependencies: dependencies.map(dependencyDto), activity },
      { status: 201 },
    );
  });
}
