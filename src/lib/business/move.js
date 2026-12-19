// Moving a business's classic work items to the Planner (Business page v2,
// step 3): every work item not moved yet becomes a Planner Task of the
// business's area. Items planned from an Inbox idea go into that idea's
// project (a milestone of the area); the rest are the area's standing work,
// filed under a topic (definition, legal, team…). Nothing is deleted: the
// work items stay and are marked `movedTo`.
//
// This file only works out what to write, from plain objects, so it can be
// tested without a database; src/app/api/business/move/route.js writes it.
// Imports carry their .js extension so node tests can load it.

import { normaliseEstimate, ideaKindOf } from "./engine.js";
import { topicOf } from "./topics.js";
import { PHASE_KEYS } from "./phases.js";

const phaseIndex = (key) => {
  const i = PHASE_KEYS.indexOf(key);
  return i < 0 ? PHASE_KEYS.length : i;
};
const str = (value) => (value == null ? null : String(value));

/**
 * The move, worked out.
 *
 *   items         [{ id, phaseKey, area, order, title, description, notes,
 *                    status, estimate, crash, link, startedAt, idea, movedTo }]
 *   dependencies  [{ item, dependsOn }]  (the business's edges)
 *   ideas         [{ id, title, notes, kind, project }]  (its planned ideas)
 *   lastOrder     the highest `order` among the area's tasks, or null
 *   now           the start time given to items under way with no startedAt
 *
 * Returns {
 *   tasks:    [{ key, from, title, notes, idea, projectIdea, topic, estimate,
 *                crash, link, completed, startedAt, order, waitsOn: [key] }]
 *             in the business's phase and order sequence; `key` is the
 *             work item id, `projectIdea` the idea whose project it goes in
 *   projects: [{ idea, name, kind, goal, existing }]  one per planned idea
 *             with items being moved; `existing` = the idea's project id,
 *             to reuse when it still exists
 *   skipped:  how many items were moved before
 * }
 */
export function planMove({ items = [], dependencies = [], ideas = [], lastOrder = null, now = new Date(), quickHours = 4, quickTasks = 5 } = {}) {
  const pending = items
    .filter((item) => !item.movedTo)
    .sort(
      (a, b) =>
        phaseIndex(a.phaseKey) - phaseIndex(b.phaseKey) ||
        (a.order ?? 0) - (b.order ?? 0) ||
        String(a.id).localeCompare(String(b.id)),
    );
  const skipped = items.length - pending.length;
  const plannedIdeas = new Map(ideas.map((idea) => [str(idea.id), idea]));
  const moving = new Set(pending.map((item) => str(item.id)));

  // The tasks each prerequisite edge gives, only between items moved now.
  const waits = new Map();
  for (const d of dependencies) {
    const item = str(d.item);
    const before = str(d.dependsOn);
    if (!moving.has(item) || !moving.has(before) || item === before) continue;
    if (!waits.has(item)) waits.set(item, []);
    if (!waits.get(item).includes(before)) waits.get(item).push(before);
  }

  const start = Number.isFinite(lastOrder) ? lastOrder + 1 : 0;
  const tasks = pending.map((item, index) => {
    const idea = str(item.idea);
    const projectIdea = idea && plannedIdeas.has(idea) ? idea : null;
    const notes = [item.description, item.notes].map((text) => String(text || "").trim()).filter(Boolean).join("\n\n");
    const started = item.status !== "not_started";
    return {
      key: str(item.id),
      from: str(item.id),
      title: item.title,
      notes,
      idea,
      projectIdea,
      // An idea's tasks belong to its project; the rest is standing work by topic.
      topic: projectIdea ? null : topicOf({ phase: item.phaseKey, area: item.area }),
      estimate: normaliseEstimate(item.estimate),
      crash: item.crash?.hours != null ? { hours: item.crash.hours, cost: item.crash.cost ?? null } : null,
      link: item.link?.href ? { label: item.link.label || "Open", href: item.link.href } : null,
      completed: item.status === "completed",
      startedAt: item.startedAt ? new Date(item.startedAt) : started ? now : null,
      order: start + index,
      waitsOn: waits.get(str(item.id)) || [],
    };
  });

  const projects = [];
  for (const [id, idea] of plannedIdeas) {
    const own = tasks.filter((task) => task.projectIdea === id);
    if (!own.length) continue;
    projects.push({
      idea: id,
      name: String(idea.title || "Project"),
      kind: idea.kind || ideaKindOf(own, { quickHours, quickTasks }),
      goal: String(idea.notes || "").trim(),
      existing: str(idea.project),
    });
  }
  return { tasks, projects, skipped };
}
