// Server-side helpers for the Business API: validation, DTOs, ownership
// checks, the snapshot every screen is drawn from, the structure a new
// business starts with, and the activity log. Server only: it imports the
// models. phases.js, blueprint.js, engine.js and metrics.js are shared with
// the browser.

import { z } from "zod";
import Business from "@/models/Business";
import BusinessPhase from "@/models/BusinessPhase";
import BusinessWorkItem from "@/models/BusinessWorkItem";
import BusinessDependency from "@/models/BusinessDependency";
import BusinessMetric from "@/models/BusinessMetric";
import BusinessActivity from "@/models/BusinessActivity";
import Project from "@/models/Project";
import ProjectMilestone from "@/models/ProjectMilestone";
import Session from "@/models/Session";
import Task from "@/models/Task";
import { PHASES, PHASE_KEYS, BUSINESS_TYPE_KEYS, BUSINESS_CURRENCIES, LIMITS } from "./phases";
import { blueprintFor } from "./blueprint";
import { DEFAULT_METRICS } from "./metrics";
import { buildGraph, blockersOf, normaliseEstimate } from "./engine";
import { isSafeHref, linkLabel } from "./links";

export const SIGN_IN = { signInMessage: "Sign in to use Business.", feature: "business" };

/* ── validation ────────────────────────────────────────── */

export const objectId = z.string().regex(/^[0-9a-fA-F]{24}$/, "Invalid id");
export const phaseKey = z.enum(PHASE_KEYS);
export const businessName = z.string().trim().min(1, "Give the business a name").max(LIMITS.name);
export const businessType = z.enum(BUSINESS_TYPE_KEYS);
export const businessCurrency = z.enum(BUSINESS_CURRENCIES);
export const descriptionText = z.string().trim().max(LIMITS.description);
export const itemTitle = z.string().trim().min(1, "Give the work item a title").max(LIMITS.title);
export const areaName = z.string().trim().min(1, "Choose an area").max(LIMITS.area);

const hours = z.number().min(0).max(LIMITS.estimateHours);
/** Three guesses in hours; null clears the estimate. Stored in order (best ≤ likely ≤ worst). */
export const estimateInput = z
  .object({ optimistic: hours.optional(), likely: hours, pessimistic: hours.optional() })
  .nullable()
  .transform((value) => normaliseEstimate(value));

/** How fast an item could go if rushed, and the extra cost; null removes it. */
export const crashInput = z
  .object({ hours: hours, cost: z.number().min(0).max(1e7).nullable().optional() })
  .nullable()
  .transform((value) => (value ? { hours: Math.round(value.hours * 10) / 10, cost: value.cost ?? null } : null));

/** A link out to where the work happens; null removes it. */
export const linkInput = z
  .object({
    label: z.string().trim().max(60).optional(),
    href: z.string().trim().max(300).refine(isSafeHref, "Use a web address (https://…) or a page of this app (/…)"),
  })
  .nullable()
  .transform((value) => (value ? { label: value.label || linkLabel(value.href), href: value.href } : null));

/** A day ("YYYY-MM-DD") or null. */
export const dayInput = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, "Use a date")
  .nullable();

/** A task of an idea's breakdown, as the browser sends it. */
export const ideaTaskInput = z.object({
  title: itemTitle,
  phase: phaseKey.default("build"),
  area: z.string().trim().max(LIMITS.area).default(""),
  estimate: estimateInput.optional().default(null),
  after: z.array(z.number().int().min(0).max(LIMITS.tasksPerIdea)).max(LIMITS.tasksPerIdea).default([]),
});
export const ideaTasksInput = z.array(ideaTaskInput).max(LIMITS.tasksPerIdea);

/** Throwable error that `run()` turns into a JSON response. `extra` is merged into the body. */
export function apiError(status, message, extra = null) {
  const error = new Error(message);
  error.status = status;
  error.extra = extra;
  return error;
}

/** Runs a route body, mapping apiError() to its status and anything else to 500. */
export async function run(label, fn) {
  try {
    return await fn();
  } catch (error) {
    if (error?.status && error.status < 500) {
      return Response.json({ error: error.message, ...(error.extra || {}) }, { status: error.status });
    }
    console.error(`[business] ${label} failed`, error);
    return Response.json({ error: "Something went wrong in Business." }, { status: 500 });
  }
}

/* ── DTOs ──────────────────────────────────────────────── */

const idOrNull = (value) => (value ? String(value) : null);

export function businessDto(business) {
  return {
    id: String(business._id),
    name: business.name,
    type: business.type || "other",
    description: business.description || "",
    currency: business.currency || "EUR",
    target: business.target || null,
    studioOrg: business.studioOrg || null,
    area: business.area || null,
    link: business.link?.href ? { label: business.link.label || "Open", href: business.link.href } : null,
    cycle: business.cycle || 1,
    loops: (business.loops || []).map((loop) => ({
      id: String(loop._id),
      title: loop.title,
      number: loop.number,
      origin: idOrNull(loop.origin),
      createdAt: loop.createdAt,
    })),
    createdAt: business.createdAt,
    updatedAt: business.updatedAt,
  };
}

export function phaseDto(phase) {
  return {
    id: String(phase._id),
    key: phase.key,
    order: phase.order ?? 0,
    name: phase.name,
    description: phase.description || "",
    weight: phase.weight ?? 1,
  };
}

export function itemDto(item) {
  return {
    id: String(item._id),
    phase: item.phaseKey,
    phaseId: String(item.phase),
    area: item.area,
    title: item.title,
    description: item.description || "",
    notes: item.notes || "",
    status: item.status,
    order: item.order ?? 0,
    weight: item.weight ?? 1,
    templateKey: item.templateKey || null,
    loop: idOrNull(item.loop),
    link: item.link?.href ? { label: item.link.label || "Open", href: item.link.href } : null,
    estimate: normaliseEstimate(item.estimate),
    crash: item.crash?.hours != null ? { hours: item.crash.hours, cost: item.crash.cost ?? null } : null,
    idea: idOrNull(item.idea),
    movedTo: idOrNull(item.movedTo),
    startedAt: item.startedAt || null,
    completedAt: item.completedAt || null,
    createdAt: item.createdAt,
    updatedAt: item.updatedAt,
  };
}

const dayOf = (value) => (value ? new Date(value).toISOString().slice(0, 10) : null);

/* ── areas, projects and tasks (Business page v2) ────────── */
//
// An area is a Planner Project (Lexis Hub, UniEuropeia, My tasks); a
// business may be linked to one (Business.area). A project is a milestone
// of an area (ProjectMilestone). A task is a Planner Task of the area,
// optionally of one of its projects.

/** A task's status in Business terms: completed, in progress (started), or not started. */
export function taskStatusOf(task) {
  if (task.completed) return "completed";
  return task.startedAt ? "in_progress" : "not_started";
}

export function areaDto(area, business = null) {
  return {
    id: String(area._id),
    name: area.name,
    color: area.headerColor || "blue",
    business: business ? { id: String(business._id), name: business.name } : null,
  };
}

/** A milestone as an Operations project. `actualMinutes`: timer focus time on its tasks. */
export function projectDto(milestone, actualMinutes = 0) {
  return {
    id: String(milestone._id),
    name: milestone.name,
    area: String(milestone.project),
    kind: milestone.kind || "project",
    goal: milestone.goal || "",
    idea: milestone.idea || null,
    status: milestone.status || "planned",
    startDate: dayOf(milestone.startDate),
    endDate: dayOf(milestone.endDate),
    order: milestone.order ?? 0,
    actualMinutes,
  };
}

export function taskDto(task) {
  return {
    id: String(task._id),
    source: "task",
    title: task.title,
    notes: task.notes || "",
    area: String(task.project),
    project: idOrNull(task.milestone),
    topic: task.topic || null,
    status: taskStatusOf(task),
    estimate: normaliseEstimate(task.estimate),
    crash: task.crash?.hours != null ? { hours: task.crash.hours, cost: task.crash.cost ?? null } : null,
    waitsOn: (task.waitsOn || []).map(String),
    link: task.link?.href ? { label: task.link.label || "Open", href: task.link.href } : null,
    idea: task.idea || null,
    order: task.order ?? 0,
    scheduledDate: dayOf(task.scheduledDate),
    movedFrom: idOrNull(task.movedFrom),
  };
}

/**
 * Everything the user has under way: business work items in progress (not
 * moved to the Planner) and Planner tasks started and not completed.
 * [{ id, title, kind: "item" | "task" }], at most `limit`.
 */
export async function underWayFor(userId, { exceptItem = null, exceptTask = null, limit = 20 } = {}) {
  const [items, tasks] = await Promise.all([
    BusinessWorkItem.find({ user: userId, status: "in_progress", movedTo: null, ...(exceptItem ? { _id: { $ne: exceptItem } } : {}) })
      .select("title")
      .limit(limit),
    Task.find({ user: userId, completed: false, startedAt: { $ne: null }, ...(exceptTask ? { _id: { $ne: exceptTask } } : {}) })
      .select("title")
      .limit(limit),
  ]);
  return [...items.map((i) => ({ id: String(i._id), title: i.title, kind: "item" })), ...tasks.map((t) => ({ id: String(t._id), title: t.title, kind: "task" }))];
}

/** The user's Planner project with this id (an area), or a 404. */
export async function assertArea(userId, id) {
  const area = await Project.findOne({ _id: id, user: userId });
  if (!area) throw apiError(404, "Area not found");
  return area;
}

/** The user's milestone with this id (a project), or a 404. */
export async function assertMilestone(userId, id) {
  const milestone = await ProjectMilestone.findOne({ _id: id, user: userId });
  if (!milestone) throw apiError(404, "Project not found");
  return milestone;
}

/**
 * Minutes of focus the timer logged on each project of an area. A session
 * names its area (currentProject.title) and the tasks worked on (titles);
 * its focus time is shared equally among them, and a task's share counts for
 * the project the task is in. Map(milestone id → minutes).
 */
export async function minutesByProject(userId, area, tasks = []) {
  const projectOfTitle = new Map();
  for (const task of tasks) if (task.milestone) projectOfTitle.set(String(task.title).trim().toLowerCase(), String(task.milestone));
  const out = new Map();
  if (!projectOfTitle.size) return out;
  const sessions = await Session.find({ user: userId, "currentProject.title": area.name }).select("focusTime tasks.task").lean();
  for (const session of sessions) {
    const titles = (session.tasks || []).map((t) => String(t.task || "").trim().toLowerCase()).filter(Boolean);
    if (!titles.length) continue;
    const share = (session.focusTime || 0) / titles.length;
    for (const title of titles) {
      const project = projectOfTitle.get(title);
      if (project) out.set(project, (out.get(project) || 0) + share);
    }
  }
  return out;
}

export function ideaDto(idea) {
  return {
    id: String(idea._id),
    title: idea.title,
    notes: idea.notes || "",
    business: idOrNull(idea.business),
    status: idea.status,
    kind: idea.kind || null,
    area: idea.area || null,
    project: idea.project || null,
    revisitOn: idea.revisitOn || null,
    source: idea.source || "inbox",
    tasks: (idea.tasks || []).map((task) => ({
      title: task.title,
      phase: task.phase || "build",
      area: task.area || "",
      estimate: normaliseEstimate(task.estimate),
      after: [...(task.after || [])],
    })),
    plannedAt: idea.plannedAt || null,
    createdAt: idea.createdAt,
    updatedAt: idea.updatedAt,
  };
}

export function dependencyDto(dep) {
  return { id: String(dep._id), item: String(dep.item), dependsOn: String(dep.dependsOn) };
}

export function metricDto(metric) {
  return {
    id: String(metric._id),
    key: metric.key,
    label: metric.label,
    kind: metric.kind,
    hint: metric.hint || "",
    value: metric.value ?? null,
    target: metric.target ?? null,
    pinned: !!metric.pinned,
    order: metric.order ?? 0,
    source: metric.source || "manual",
    history: (metric.history || []).slice(-12).map((h) => ({ value: h.value, at: h.at })),
    updatedAt: metric.updatedAt,
  };
}

export function activityDto(row) {
  return {
    id: String(row._id),
    type: row.type,
    title: row.title,
    phase: row.phaseKey || null,
    item: idOrNull(row.item),
    at: row.createdAt,
  };
}

/* ── ownership ─────────────────────────────────────────── */

/** The business with this id, which must belong to the user. */
export async function assertBusiness(userId, businessId) {
  const business = await Business.findOne({ _id: businessId, user: userId });
  if (!business) throw apiError(404, "Business not found");
  return business;
}

/** The work item with this id, which must belong to the user. */
export async function assertItem(userId, itemId) {
  const item = await BusinessWorkItem.findOne({ _id: itemId, user: userId });
  if (!item) throw apiError(404, "Work item not found");
  return item;
}

/* ── snapshot ──────────────────────────────────────────── */

/**
 * Everything the Business screens are drawn from, in one reply: the user's
 * businesses (for the switcher) and, for the one being shown, its phases,
 * work items, dependencies, metrics and recent activity. An unknown
 * `businessId` falls back to the first business rather than failing, so a
 * link to a deleted business still opens the page.
 */
export async function loadSnapshot(userId, businessId = null) {
  const all = await Business.find({ user: userId }).sort({ createdAt: 1 });
  const businesses = all.map((b) => ({ id: String(b._id), name: b.name }));
  const business = all.find((b) => String(b._id) === businessId) || all[0] || null;
  if (!business) {
    return { businesses, business: null, phases: [], items: [], dependencies: [], metrics: [], activity: [] };
  }
  const scope = { business: business._id, user: userId };
  const [phases, items, dependencies, metrics, activity] = await Promise.all([
    BusinessPhase.find(scope).sort({ order: 1 }),
    BusinessWorkItem.find(scope).sort({ phaseKey: 1, order: 1, createdAt: 1 }),
    BusinessDependency.find(scope),
    BusinessMetric.find(scope).sort({ order: 1, createdAt: 1 }),
    BusinessActivity.find(scope).sort({ createdAt: -1 }).limit(LIMITS.activity),
  ]);
  return {
    businesses,
    business: businessDto(business),
    phases: phases.map(phaseDto),
    items: items.map(itemDto),
    dependencies: dependencies.map(dependencyDto),
    metrics: metrics.map(metricDto),
    activity: activity.map(activityDto),
  };
}

/* ── structure ─────────────────────────────────────────── */

/**
 * Gives a new business its six phases, the work items its type starts with,
 * the prerequisites between them and the default metrics.
 */
export async function seedBusiness(business) {
  const base = { user: business.user, business: business._id };
  const phases = await BusinessPhase.insertMany(
    PHASES.map((phase, order) => ({
      ...base,
      key: phase.key,
      order,
      name: phase.name,
      description: phase.description,
    })),
  );
  const phaseIdByKey = new Map(phases.map((phase) => [phase.key, phase._id]));

  const { items, dependencies } = blueprintFor(business.type);
  const now = new Date();
  const created = await BusinessWorkItem.insertMany(
    items.map((item) => ({
      ...base,
      phase: phaseIdByKey.get(item.phase),
      phaseKey: item.phase,
      area: item.area,
      title: item.title,
      description: item.description,
      status: item.status,
      order: item.order,
      templateKey: item.key,
      link: item.link,
      startedAt: item.status === "completed" ? now : null,
      completedAt: item.status === "completed" ? now : null,
    })),
  );
  const itemIdByKey = new Map(created.map((item) => [item.templateKey, item._id]));

  await BusinessDependency.insertMany(
    dependencies.map((dep) => ({
      ...base,
      item: itemIdByKey.get(dep.item),
      dependsOn: itemIdByKey.get(dep.dependsOn),
    })),
  );
  await BusinessMetric.insertMany(
    DEFAULT_METRICS.map((metric, order) => ({
      ...base,
      key: metric.key,
      label: metric.label,
      kind: metric.kind,
      hint: metric.hint,
      pinned: metric.pinned,
      order,
    })),
  );
}

/** Removes a business and everything under it. */
export async function deleteBusinessData(businessId) {
  const scope = { business: businessId };
  await Promise.all([
    BusinessPhase.deleteMany(scope),
    BusinessWorkItem.deleteMany(scope),
    BusinessDependency.deleteMany(scope),
    BusinessMetric.deleteMany(scope),
    BusinessActivity.deleteMany(scope),
  ]);
  await Business.deleteOne({ _id: businessId });
}

/* ── work items ────────────────────────────────────────── */

/** The unfinished prerequisites of a work item, straight from the database. */
export async function blockersFor(item) {
  const edges = await BusinessDependency.find({ item: item._id }).select("item dependsOn");
  if (!edges.length) return [];
  const prerequisites = await BusinessWorkItem.find({
    _id: { $in: edges.map((edge) => edge.dependsOn) },
    business: item.business,
  }).select("title status phaseKey");
  const graph = buildGraph(
    [{ id: String(item._id), status: item.status }, ...prerequisites.map((p) => ({ id: String(p._id), status: p.status, title: p.title, phase: p.phaseKey }))],
    edges.map((edge) => ({ item: String(edge.item), dependsOn: String(edge.dependsOn) })),
  );
  return blockersOf(String(item._id), graph).map((blocker) => ({
    id: blocker.id,
    title: blocker.title,
    phase: blocker.phase,
  }));
}

/** Where a new item goes: after the last one in its phase. */
export async function nextOrder(businessId, phase) {
  const last = await BusinessWorkItem.findOne({ business: businessId, phaseKey: phase }).sort({ order: -1 }).select("order");
  return last ? (last.order ?? 0) + 1 : 0;
}

/* ── activity ──────────────────────────────────────────── */

/**
 * Appends to the activity log and returns the new rows as DTOs, so the
 * route can hand them to the browser with its reply. A log that fails to
 * write must never fail the change it describes.
 *
 * @param {object} business the Business document
 * @param {{ type: string, title: string, phaseKey?: string, item?: any }[]} entries
 */
export async function logActivity(business, entries) {
  try {
    const rows = await BusinessActivity.insertMany(
      entries.map((entry) => ({
        user: business.user,
        business: business._id,
        type: entry.type,
        title: String(entry.title).slice(0, 300),
        phaseKey: entry.phaseKey || null,
        item: entry.item || null,
      })),
    );
    return rows.map(activityDto).reverse();
  } catch (error) {
    console.warn("[business] could not write the activity log:", error?.message || error);
    return [];
  }
}
