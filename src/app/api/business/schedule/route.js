import { z } from "zod";
import { connectToDB } from "@/lib/db";
import Business from "@/models/Business";
import BusinessWorkItem from "@/models/BusinessWorkItem";
import BusinessDependency from "@/models/BusinessDependency";
import BusinessPlanSettings from "@/models/BusinessPlanSettings";
import Project from "@/models/Project";
import ProjectMilestone from "@/models/ProjectMilestone";
import Task from "@/models/Task";
import { requireUser } from "@/lib/sessionAuth";
import { validateJsonBody } from "@/utils/apiValidation";
import { SIGN_IN, run, taskStatusOf } from "@/lib/business/server";
import { normaliseEstimate } from "@/lib/business/engine";
import { buildPlanGroups, typedDates } from "@/lib/business/planGroups";

// The Plan (Gantt) across all of a user's areas: the open planned tasks of
// each area (Planner projects), its projects (milestones), the classic
// business work items not moved to the Planner yet, the prerequisites
// between them and the plan settings. Grouping rules: buildPlanGroups in
// src/lib/business/planGroups.js. The schedule itself (critical path,
// dates) is worked out in the browser by planSchedule() in engine.js, so a
// setting changes the chart at once.
//
// → { businesses: [{ id, name, kind: "area"|"business", areaId, businessId,
//       businessName, currency, target, link, studioOrg, dates, color }],
//     projects: [{ id, business, name, kind, target, dates,
//       progress: { done, total, doneTitles } | null }],
//     items: [{ id, source: "task"|"item", business, project, title, phase,
//       status, estimate, crash, order, idea, link, dates, areaId, businessId }],
//     dependencies: [{ item, dependsOn }], settings }

const DONE_TITLES = 12; // done tasks named per project; the rest are a count

const DEFAULTS = { hoursPerDay: 4, workdays: [1, 2, 3, 4, 5], mode: "solo" };

const settingsDto = (doc) => ({
  hoursPerDay: doc?.hoursPerDay ?? DEFAULTS.hoursPerDay,
  workdays: doc?.workdays?.length ? [...doc.workdays] : DEFAULTS.workdays,
  mode: doc?.mode || DEFAULTS.mode,
});
const linkOf = (link) => (link?.href ? { label: link.label || "Open", href: link.href } : null);
const crashOf = (crash) => (crash?.hours != null ? { hours: crash.hours, cost: crash.cost ?? null } : null);
const dayOf = (date) => (date ? new Date(date).toISOString().slice(0, 10) : null);
// The dates the user typed on an area, project or task.
const datesOf = (doc) => typedDates(dayOf(doc.startDate), dayOf(doc.endDate));

// GET /api/business/schedule
export async function GET(req) {
  const auth = await requireUser(req, SIGN_IN);
  if (!auth.ok) return auth.response;

  return run("GET schedule", async () => {
    await connectToDB();
    const [areas, businesses, items, settings, tasks, milestones] = await Promise.all([
      Project.find({ user: auth.userId, isTemporary: { $ne: true } }).sort({ createdAt: 1 }).select("name headerColor startDate endDate"),
      Business.find({ user: auth.userId }).sort({ createdAt: 1 }).select("name currency target link studioOrg area"),
      BusinessWorkItem.find({ user: auth.userId, status: { $ne: "completed" }, movedTo: null }).select(
        "business title phaseKey status estimate crash order idea link",
      ),
      BusinessPlanSettings.findOne({ user: auth.userId }),
      Task.find({ user: auth.userId, completed: false }).select("project milestone topic title startedAt completed estimate crash order idea link waitsOn startDate endDate"),
      ProjectMilestone.find({ user: auth.userId }).sort({ order: 1, createdAt: 1 }).select("name project kind status startDate endDate"),
    ]);
    // Each open project's done / total (as milestoneProgress() counts it) and
    // the names of its latest done tasks, for the Plan's hover card.
    const openProjects = milestones.filter((m) => m.status !== "completed").map((m) => m._id);
    const doneTasks = openProjects.length
      ? await Task.find({ user: auth.userId, completed: true, milestone: { $in: openProjects } })
          .sort({ updatedAt: -1 })
          .select("milestone title")
          .lean()
      : [];
    const progress = new Map();
    const count = (task, done) => {
      if (!task.milestone) return;
      const key = String(task.milestone);
      const p = progress.get(key) || { done: 0, total: 0, doneTitles: [] };
      p.total += 1;
      if (done) {
        p.done += 1;
        if (p.doneTitles.length < DONE_TITLES) p.doneTitles.push(task.title);
      }
      progress.set(key, p);
    };
    for (const t of tasks) count(t, false);
    for (const t of doneTasks) count(t, true);
    const ids = items.map((item) => item._id);
    const itemEdges = ids.length
      ? await BusinessDependency.find({ user: auth.userId, item: { $in: ids }, dependsOn: { $in: ids } }).select("item dependsOn")
      : [];
    const plan = buildPlanGroups({
      areas: areas.map((a) => ({ id: String(a._id), name: a.name, color: a.headerColor || null, dates: datesOf(a) })),
      businesses: businesses.map((b) => ({
        id: String(b._id),
        name: b.name,
        area: b.area || null,
        currency: b.currency || "EUR",
        target: b.target || null,
        studioOrg: b.studioOrg || null,
        link: linkOf(b.link),
      })),
      tasks: tasks.map((t) => ({
        id: String(t._id),
        area: String(t.project),
        project: t.milestone ? String(t.milestone) : null,
        topic: t.topic || null,
        title: t.title,
        status: taskStatusOf(t),
        estimate: normaliseEstimate(t.estimate),
        crash: crashOf(t.crash),
        order: t.order ?? 0,
        idea: t.idea || null,
        link: linkOf(t.link),
        waitsOn: (t.waitsOn || []).map(String),
        dates: datesOf(t),
      })),
      items: items.map((item) => ({
        id: String(item._id),
        business: String(item.business),
        title: item.title,
        phase: item.phaseKey,
        status: item.status,
        estimate: normaliseEstimate(item.estimate),
        crash: crashOf(item.crash),
        order: item.order ?? 0,
        idea: item.idea ? String(item.idea) : null,
        link: linkOf(item.link),
      })),
      milestones: milestones.map((m) => ({ id: String(m._id), area: String(m.project), name: m.name, kind: m.kind || "project", status: m.status, target: dayOf(m.endDate), dates: datesOf(m), progress: progress.get(String(m._id)) || null })),
      itemEdges: itemEdges.map((d) => ({ item: String(d.item), dependsOn: String(d.dependsOn) })),
    });
    return Response.json({ ...plan, settings: settingsDto(settings) });
  });
}

// PUT /api/business/schedule  { hoursPerDay?, workdays?, mode? }
export async function PUT(req) {
  const auth = await requireUser(req, SIGN_IN);
  if (!auth.ok) return auth.response;
  const body = await validateJsonBody(
    req,
    z.object({
      hoursPerDay: z.number().min(0.5).max(16).optional(),
      workdays: z.array(z.number().int().min(0).max(6)).min(1).max(7).optional(),
      mode: z.enum(["solo", "parallel"]).optional(),
    }),
  );
  if (!body.ok) return body.response;

  return run("PUT schedule settings", async () => {
    await connectToDB();
    const patch = { ...body.data };
    if (patch.workdays) patch.workdays = [...new Set(patch.workdays)].sort();
    const doc = await BusinessPlanSettings.findOneAndUpdate(
      { user: auth.userId },
      { $set: patch, $setOnInsert: { user: auth.userId } },
      { new: true, upsert: true },
    );
    return Response.json({ settings: settingsDto(doc) });
  });
}
