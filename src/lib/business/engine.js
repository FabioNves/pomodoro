// The Business rules: status, dependencies and progress. Pure functions over
// the DTOs the API returns, shared by the server (which refuses to start
// blocked work) and the browser (which recomputes everything the moment a
// work item changes, so nothing waits for a reload).
//
// Nothing here is stored. A work item keeps only "not_started", "in_progress"
// or "completed"; whether it is blocked or ready, how far a phase is, how far
// the business is and what to do next all follow from the items and the
// dependencies between them, so they can never drift.
//
//   item        { id, phase, status, weight?, order?, loop? }
//   dependency  { item, dependsOn }      "item cannot start before dependsOn is completed"
//   phase       { key, order?, weight? }

const ACTIONABLE = new Set(["in_progress", "ready", "not_started"]);

/** A usable weight: a positive number, or 1. */
function weightOf(thing) {
  const w = Number(thing?.weight);
  return Number.isFinite(w) && w > 0 ? w : 1;
}

const byOrder = (a, b) => (a.order ?? 0) - (b.order ?? 0);

/* ── graph ─────────────────────────────────────────────── */

/**
 * Index the items and the dependencies between them. Edges that point at an
 * item that no longer exists, or at themselves, are ignored.
 */
export function buildGraph(items = [], dependencies = []) {
  const byId = new Map(items.map((item) => [item.id, item]));
  const prerequisites = new Map();
  const dependents = new Map();
  for (const dep of dependencies) {
    if (dep.item === dep.dependsOn || !byId.has(dep.item) || !byId.has(dep.dependsOn)) continue;
    if (!prerequisites.has(dep.item)) prerequisites.set(dep.item, []);
    if (!dependents.has(dep.dependsOn)) dependents.set(dep.dependsOn, []);
    if (prerequisites.get(dep.item).includes(dep.dependsOn)) continue;
    prerequisites.get(dep.item).push(dep.dependsOn);
    dependents.get(dep.dependsOn).push(dep.item);
  }
  return { byId, prerequisites, dependents };
}

/** The items this one waits for, done or not. */
export function prerequisitesOf(id, graph) {
  return (graph.prerequisites.get(id) || []).map((pid) => graph.byId.get(pid));
}

/** The items that wait for this one. */
export function dependentsOf(id, graph) {
  return (graph.dependents.get(id) || []).map((did) => graph.byId.get(did));
}

/** The prerequisites that are not completed: exactly what blocks the item. */
export function blockersOf(id, graph) {
  return prerequisitesOf(id, graph).filter((item) => item.status !== "completed");
}

/**
 * Where to start in order to unblock an item: the unfinished work further up
 * the chain that is not itself waiting on anything.
 */
export function rootBlockersOf(id, graph) {
  const roots = [];
  const seen = new Set([id]);
  const stack = blockersOf(id, graph);
  while (stack.length) {
    const item = stack.pop();
    if (seen.has(item.id)) continue;
    seen.add(item.id);
    const above = blockersOf(item.id, graph);
    if (above.length) stack.push(...above);
    else roots.push(item);
  }
  return roots;
}

/**
 * Would "item depends on dependsOn" close a loop? It would when dependsOn
 * already waits, directly or not, for item.
 */
export function wouldCreateCycle(itemId, dependsOnId, graph) {
  if (itemId === dependsOnId) return true;
  const seen = new Set();
  const stack = [dependsOnId];
  while (stack.length) {
    const current = stack.pop();
    if (current === itemId) return true;
    if (seen.has(current)) continue;
    seen.add(current);
    stack.push(...(graph.prerequisites.get(current) || []));
  }
  return false;
}

/* ── status ────────────────────────────────────────────── */

/**
 * The status the screen shows for a work item:
 *   completed    it is done (and stays done even if a prerequisite is reopened)
 *   blocked      a prerequisite is not completed
 *   in_progress  started, nothing in the way
 *   ready        it had prerequisites and every one of them is completed
 *   not_started  nothing in the way, not started
 */
export function statusOf(item, graph) {
  if (item.status === "completed") return "completed";
  const prerequisites = graph.prerequisites.get(item.id) || [];
  if (prerequisites.some((pid) => graph.byId.get(pid).status !== "completed")) return "blocked";
  if (item.status === "in_progress") return "in_progress";
  return prerequisites.length ? "ready" : "not_started";
}

/** Can work happen on it right now? */
export function isActionable(status) {
  return ACTIONABLE.has(status);
}

/**
 * The status of a phase, from how many of its items are in each status:
 *   completed    every item is completed
 *   in_progress  something is under way, or some is done and more can be
 *   blocked      there is open work and none of it can move
 *   ready        nothing done yet, and a prerequisite just opened some of it
 *   not_started  nothing done yet (or no items at all)
 */
export function phaseStatusOf(counts) {
  const total = counts.completed + counts.in_progress + counts.ready + counts.blocked + counts.not_started;
  if (!total) return "not_started";
  if (counts.completed === total) return "completed";
  if (counts.in_progress > 0) return "in_progress";
  if (counts.ready + counts.not_started === 0) return "blocked";
  if (counts.completed > 0) return "in_progress";
  return counts.ready > 0 ? "ready" : "not_started";
}

/* ── progress ──────────────────────────────────────────── */

/**
 * Completed work over all work. An item in progress counts as not done:
 * five items with three completed is 60 %, whatever the other two are doing.
 * Every item weighs 1 unless it carries a `weight`.
 */
export function progressOf(items = []) {
  let total = 0;
  let done = 0;
  let weightTotal = 0;
  let weightDone = 0;
  for (const item of items) {
    const w = weightOf(item);
    total += 1;
    weightTotal += w;
    if (item.status === "completed") {
      done += 1;
      weightDone += w;
    }
  }
  const ratio = weightTotal ? weightDone / weightTotal : 0;
  return { total, done, ratio, percent: Math.round(ratio * 100) };
}

/**
 * Progress of the whole business: the average of the phases, each counting
 * by its `weight` (1 for all six today, so a plain average). A phase with no
 * work items is left out rather than counted as zero.
 */
export function overallProgressOf(phaseSummaries = []) {
  let weightTotal = 0;
  let sum = 0;
  for (const phase of phaseSummaries) {
    if (!phase.total) continue;
    const w = weightOf(phase);
    weightTotal += w;
    sum += w * phase.ratio;
  }
  const ratio = weightTotal ? sum / weightTotal : 0;
  return { ratio, percent: Math.round(ratio * 100) };
}

/* ── summary ───────────────────────────────────────────── */

const emptyCounts = () => ({ completed: 0, in_progress: 0, ready: 0, blocked: 0, not_started: 0 });

const NEXT_RANK = { in_progress: 0, ready: 1, not_started: 2 };

/**
 * Everything the screens show, from the raw snapshot.
 *
 * @returns {{
 *   graph: object,
 *   statuses: Map<string, string>,
 *   phases: object[],            one summary per phase, in order
 *   overall: { ratio: number, percent: number },
 *   counts: object,              items per status, whole business
 *   total: number, done: number, open: number,
 *   nextActions: object[],       actionable items, best first
 * }}
 */
export function summarize({ phases = [], items = [], dependencies = [] } = {}) {
  const graph = buildGraph(items, dependencies);
  const statuses = new Map(items.map((item) => [item.id, statusOf(item, graph)]));
  const orderedPhases = [...phases].sort(byOrder);
  const phaseOrder = new Map(orderedPhases.map((phase, index) => [phase.key, index]));
  const openDependents = (id) =>
    (graph.dependents.get(id) || []).filter((did) => graph.byId.get(did).status !== "completed").length;

  const counts = emptyCounts();
  for (const status of statuses.values()) counts[status] += 1;

  const phaseSummaries = orderedPhases.map((phase) => {
    const own = items.filter((item) => item.phase === phase.key).sort(byOrder);
    const phaseCounts = emptyCounts();
    for (const item of own) phaseCounts[statuses.get(item.id)] += 1;

    // What the blocked items of this phase wait for, the most wanted first.
    const waiting = new Map();
    for (const item of own) {
      if (statuses.get(item.id) !== "blocked") continue;
      for (const blocker of blockersOf(item.id, graph)) {
        const entry = waiting.get(blocker.id) || { item: blocker, blocks: 0 };
        entry.blocks += 1;
        waiting.set(blocker.id, entry);
      }
    }
    const waitingOn = [...waiting.values()].sort(
      (a, b) =>
        Number(a.item.phase === phase.key) - Number(b.item.phase === phase.key) ||
        b.blocks - a.blocks ||
        (phaseOrder.get(a.item.phase) ?? 0) - (phaseOrder.get(b.item.phase) ?? 0) ||
        byOrder(a.item, b.item),
    );

    const next =
      own.find((item) => statuses.get(item.id) === "in_progress") ||
      own.find((item) => statuses.get(item.id) === "ready") ||
      own.find((item) => statuses.get(item.id) === "not_started") ||
      null;

    return {
      ...phase,
      ...progressOf(own),
      counts: phaseCounts,
      status: phaseStatusOf(phaseCounts),
      actionable: phaseCounts.in_progress + phaseCounts.ready + phaseCounts.not_started,
      waitingOn,
      next,
    };
  });

  const nextActions = items
    .filter((item) => isActionable(statuses.get(item.id)))
    .map((item) => ({ item, status: statuses.get(item.id), unlocks: openDependents(item.id) }))
    .sort(
      (a, b) =>
        NEXT_RANK[a.status] - NEXT_RANK[b.status] ||
        (phaseOrder.get(a.item.phase) ?? 0) - (phaseOrder.get(b.item.phase) ?? 0) ||
        b.unlocks - a.unlocks ||
        byOrder(a.item, b.item),
    );

  return {
    graph,
    statuses,
    phases: phaseSummaries,
    overall: overallProgressOf(phaseSummaries),
    counts,
    total: items.length,
    done: counts.completed,
    open: items.length - counts.completed,
    nextActions,
  };
}

/* ── improvement loops ─────────────────────────────────── */

/**
 * Where each improvement loop stands: its steps in phase order, how many are
 * done, and the step it is on now (null once it has been round the cycle).
 */
export function loopSummaries(loops = [], items = [], statuses = new Map(), phases = []) {
  const phaseOrder = new Map([...phases].sort(byOrder).map((phase, index) => [phase.key, index]));
  return loops.map((loop) => {
    const steps = items
      .filter((item) => item.loop === loop.id)
      .sort((a, b) => (phaseOrder.get(a.phase) ?? 0) - (phaseOrder.get(b.phase) ?? 0) || byOrder(a, b))
      .map((item) => ({ item, status: statuses.get(item.id) || "not_started" }));
    const done = steps.filter((step) => step.status === "completed").length;
    const current = steps.find((step) => step.status !== "completed") || null;
    return { ...loop, steps, done, total: steps.length, current, finished: steps.length > 0 && done === steps.length };
  });
}

/* ── estimates (PERT) ──────────────────────────────────── */

//   estimate   { optimistic, likely, pessimistic }   hours of work
//
// Three guesses rather than one: the expected time is (a + 4m + b) / 6 and
// the spread (b − a) / 6 says how sure the guess is. Phase 2 (the critical
// path) and Phase 3 (the 90% date) are built on these two numbers.

const hoursOf = (value) => {
  const n = Number(value);
  return Number.isFinite(n) && n >= 0 ? n : null;
};
const round1 = (n) => Math.round(n * 10) / 10;

/**
 * A clean estimate, or null when there is none. A missing optimistic or
 * pessimistic guess falls back to the likely one; the three are put in order
 * so a slip of the finger (best case above worst case) cannot invert them.
 */
export function normaliseEstimate(estimate) {
  if (!estimate) return null;
  const likely = hoursOf(estimate.likely);
  if (likely == null) return null;
  const optimistic = hoursOf(estimate.optimistic) ?? likely;
  const pessimistic = hoursOf(estimate.pessimistic) ?? likely;
  const [a, m, b] = [optimistic, likely, pessimistic].sort((x, y) => x - y);
  return { optimistic: round1(a), likely: round1(m), pessimistic: round1(b) };
}

/** Expected hours of an estimate, (a + 4m + b) / 6, or null. */
export function expectedHours(estimate) {
  const e = normaliseEstimate(estimate);
  return e ? round1((e.optimistic + 4 * e.likely + e.pessimistic) / 6) : null;
}

/** The spread of an estimate, (b − a) / 6, or null. */
export function estimateSpread(estimate) {
  const e = normaliseEstimate(estimate);
  return e ? round1((e.pessimistic - e.optimistic) / 6) : null;
}

/**
 * A new most-likely guess that keeps the shape of the old estimate: best
 * and worst case move by the same ratio, so editing one number on a phone
 * does not lose the range the AI (or the user) gave.
 */
export function withLikely(estimate, likely) {
  const next = hoursOf(likely);
  if (next == null) return null;
  const e = normaliseEstimate(estimate);
  if (!e || e.likely === 0) return normaliseEstimate({ likely: next });
  const ratio = next / e.likely;
  return normaliseEstimate({ optimistic: e.optimistic * ratio, likely: next, pessimistic: e.pessimistic * ratio });
}

/**
 * Hours for a list of things that carry an `estimate`: the sum of the
 * expected hours, the range, and how many have no estimate at all.
 */
export function totalHours(things = []) {
  let expected = 0;
  let low = 0;
  let high = 0;
  let missing = 0;
  for (const thing of things) {
    const e = normaliseEstimate(thing?.estimate);
    if (!e) {
      missing += 1;
      continue;
    }
    expected += (e.optimistic + 4 * e.likely + e.pessimistic) / 6;
    low += e.optimistic;
    high += e.pessimistic;
  }
  return { expected: round1(expected), low: round1(low), high: round1(high), missing };
}

/** "45 min", "3 h", "2.5 h", "12 h"; "–" when unknown. */
export function formatHours(hours) {
  if (hours == null || !Number.isFinite(hours)) return "–";
  if (hours > 0 && hours < 1) return `${Math.max(5, Math.round((hours * 60) / 5) * 5)} min`;
  return `${round1(hours)} h`;
}

/* ── work in progress ──────────────────────────────────── */

/**
 * May one more work item start? `inProgress` is what is under way now across
 * all of the user's businesses (the item itself left out).
 */
export function canStartMore(inProgress = [], limit = 3) {
  return inProgress.length < limit;
}

/* ── ideas ─────────────────────────────────────────────── */

//   idea   { id, status: "inbox" | "planned" | "dropped", revisitOn? }
//
// Only those three are stored. Whether an idea waits for later, is active or
// is done follows from the date and from the work items planned from it.

/**
 * Where an idea stands:
 *   dropped  let go of
 *   done     planned, and every work item planned from it is completed
 *   active   planned, with work still open
 *   later    in the inbox, put off until revisitOn
 *   inbox    waiting to be decided
 * `items` are the work items planned from this idea; `today` is "YYYY-MM-DD".
 */
export function ideaStateOf(idea, items = [], today = null) {
  if (idea.status === "dropped") return "dropped";
  if (idea.status === "planned") {
    return items.length > 0 && items.every((item) => item.status === "completed") ? "done" : "active";
  }
  const revisit = idea.revisitOn ? String(idea.revisitOn).slice(0, 10) : null;
  if (revisit && today && revisit > today) return "later";
  return "inbox";
}

/**
 * The ideas that are planned and still have open work, and count against
 * the limit: a quick job (kind "quick") does not.
 */
export function activeIdeasOf(ideas = [], items = []) {
  const byIdea = new Map();
  for (const item of items) {
    if (!item.idea) continue;
    if (!byIdea.has(item.idea)) byIdea.set(item.idea, []);
    byIdea.get(item.idea).push(item);
  }
  return ideas.filter((idea) => idea.kind !== "quick" && ideaStateOf(idea, byIdea.get(idea.id) || []) === "active");
}

/**
 * How big a planned idea is: "quick" (a checklist, no schedule, not counted
 * against the idea limit) when it is at most LIMITS.quickTasks tasks and
 * LIMITS.quickHours expected hours, else "project".
 */
export function ideaKindOf(tasks = [], { quickHours = 4, quickTasks = 5 } = {}) {
  const list = Array.isArray(tasks) ? tasks : [];
  if (list.length > quickTasks) return "project";
  return totalHours(list).expected <= quickHours ? "quick" : "project";
}

/**
 * Where a project is in the three steps of project management (the UE
 * course: planeamento, programação, controlo), from its tasks:
 *   plan      no tasks yet, or open tasks without a time estimate
 *   schedule  every task has a time and nothing has started
 *   control   work has started
 *   done      every task is completed
 * A quick job skips "schedule": it goes from plan to control.
 */
export function projectStepOf(items = [], kind = "project") {
  if (!items.length) return "plan";
  if (items.every((item) => item.status === "completed")) return "done";
  const open = items.filter((item) => item.status !== "completed");
  const started = items.some((item) => item.status === "in_progress" || item.status === "completed");
  if (started) return "control";
  if (kind === "quick") return "plan";
  return open.some((item) => normaliseEstimate(item.estimate) == null) ? "plan" : "schedule";
}

/**
 * Tasks that point at each other by position ("after": [indexes]) are
 * checked before they become work items: positions that do not exist, a task
 * waiting on itself and anything that would close a loop are dropped, so the
 * prerequisites always form a plan that can be done in some order.
 */
export function cleanTaskOrder(tasks = []) {
  const kept = tasks.map(() => []);
  const graph = { prerequisites: new Map(), byId: new Map() };
  tasks.forEach((_, index) => {
    graph.byId.set(String(index), { id: String(index) });
    graph.prerequisites.set(String(index), []);
  });
  tasks.forEach((task, index) => {
    for (const raw of task?.after || []) {
      const before = Number(raw);
      if (!Number.isInteger(before) || before < 0 || before >= tasks.length || before === index) continue;
      if (kept[index].includes(before)) continue;
      if (wouldCreateCycle(String(index), String(before), graph)) continue;
      kept[index].push(before);
      graph.prerequisites.get(String(index)).push(String(before));
    }
  });
  return tasks.map((task, index) => ({ ...task, after: kept[index] }));
}

/**
 * The task list without the task at `index`. What waited for the removed
 * task now waits for what it waited for, so the order of the rest holds.
 */
export function removeTask(tasks = [], index) {
  const removed = tasks[index];
  if (!removed) return tasks;
  const inherited = removed.after || [];
  const shift = (n) => (n > index ? n - 1 : n);
  return cleanTaskOrder(
    tasks
      .filter((_, i) => i !== index)
      .map((task) => {
        const after = task.after || [];
        const next = after.includes(index) ? [...after.filter((n) => n !== index), ...inherited] : after;
        return { ...task, after: [...new Set(next)].map(shift) };
      }),
  );
}

/* ── critical path (CPM) ───────────────────────────────── */

//   task   { id, hours }        hours of work (the PERT expected time)
//   edge   { item, dependsOn }  as everywhere else
//
// Times are hours of work from "now", not dates; workCalendar() below turns
// them into days. Completed work is not part of a plan: leave it out, and
// leave out the edges to it (a done prerequisite holds nothing back).

const EPS = 1e-6;

/**
 * The tasks in an order where every prerequisite comes first (Kahn). Edges
 * that would close a loop are left out rather than failing the whole plan;
 * the server refuses them anyway.
 */
function topoOrder(tasks, edges) {
  const ids = new Set(tasks.map((t) => t.id));
  const preds = new Map(tasks.map((t) => [t.id, []]));
  const succs = new Map(tasks.map((t) => [t.id, []]));
  for (const e of edges) {
    if (!ids.has(e.item) || !ids.has(e.dependsOn) || e.item === e.dependsOn) continue;
    if (preds.get(e.item).includes(e.dependsOn)) continue;
    preds.get(e.item).push(e.dependsOn);
    succs.get(e.dependsOn).push(e.item);
  }
  const indegree = new Map(tasks.map((t) => [t.id, preds.get(t.id).length]));
  const queue = tasks.filter((t) => indegree.get(t.id) === 0).map((t) => t.id);
  const order = [];
  const placed = new Set();
  while (order.length < tasks.length) {
    if (!queue.length) {
      // A loop: release the first task still waiting and drop its open edges.
      const stuck = tasks.find((t) => !placed.has(t.id));
      preds.set(stuck.id, preds.get(stuck.id).filter((p) => placed.has(p)));
      queue.push(stuck.id);
      continue;
    }
    const id = queue.shift();
    if (placed.has(id)) continue;
    placed.add(id);
    order.push(id);
    for (const next of succs.get(id)) {
      indegree.set(next, indegree.get(next) - 1);
      if (indegree.get(next) === 0) queue.push(next);
    }
  }
  // Keep only the edges the order respects.
  const position = new Map(order.map((id, i) => [id, i]));
  for (const [id, list] of preds) preds.set(id, list.filter((p) => position.get(p) < position.get(id)));
  for (const [id] of succs) succs.set(id, []);
  for (const [id, list] of preds) for (const p of list) succs.get(p).push(id);
  return { order, preds, succs };
}

/**
 * The critical path method: a forward pass for the earliest start and finish
 * of each task, a backward pass for the latest, and the slack between them.
 * A task with no slack is critical: any delay to it delays the end.
 *
 * Returns { byId: Map(id → { es, ef, ls, lf, slack, critical }), length,
 * order, critical: [ids on the critical path, in order] }.
 */
export function criticalPath(tasks = [], edges = []) {
  const hours = new Map(tasks.map((t) => [t.id, Math.max(0, Number(t.hours) || 0)]));
  const { order, preds, succs } = topoOrder(tasks, edges);
  const byId = new Map();
  for (const id of order) {
    const es = Math.max(0, ...preds.get(id).map((p) => byId.get(p).ef));
    byId.set(id, { es, ef: es + hours.get(id) });
  }
  const length = Math.max(0, ...[...byId.values()].map((t) => t.ef));
  for (const id of [...order].reverse()) {
    const node = byId.get(id);
    const lf = Math.min(length, ...succs.get(id).map((s) => byId.get(s).ls));
    node.lf = lf;
    node.ls = lf - hours.get(id);
    node.slack = Math.max(0, node.ls - node.es);
    node.critical = node.slack < EPS;
  }
  return { byId, length, order, critical: order.filter((id) => byId.get(id).critical) };
}

/**
 * One person, one task at a time: the order a single person works through
 * the tasks, respecting prerequisites. Among the tasks that can go next,
 * work already in progress comes first, then the one with the least slack
 * (the critical path), then the earliest CPM start, then `rank`.
 *
 *   task  { id, hours, inProgress?, rank? }
 *   cpm   Map(id → { es, slack }) from criticalPath (all businesses merged)
 *
 * Returns Map(id → { start, finish }) in hours of work from now, and the
 * total.
 */
export function soloSchedule(tasks = [], edges = [], cpm = new Map()) {
  const { preds } = topoOrder(tasks, edges);
  const byId = new Map(tasks.map((t) => [t.id, t]));
  const done = new Map();
  const waiting = new Set(tasks.map((t) => t.id));
  let cursor = 0;
  const key = (id) => {
    const t = byId.get(id);
    const c = cpm.get(id) || { es: 0, slack: 0 };
    return [t.inProgress ? 0 : 1, c.slack, c.es, t.rank ?? 0];
  };
  const before = (a, b) => {
    const ka = key(a);
    const kb = key(b);
    for (let i = 0; i < ka.length; i += 1) if (Math.abs(ka[i] - kb[i]) > EPS) return ka[i] < kb[i];
    return false;
  };
  while (waiting.size) {
    let next = null;
    for (const id of waiting) {
      if (!preds.get(id).every((p) => done.has(p))) continue;
      if (next === null || before(id, next)) next = id;
    }
    const hours = Math.max(0, Number(byId.get(next).hours) || 0);
    done.set(next, { start: cursor, finish: cursor + hours });
    cursor += hours;
    waiting.delete(next);
  }
  return { byId: done, length: cursor };
}

/* ── work calendar ─────────────────────────────────────── */

const DAY_MS = 86400000;
const toUtc = (day) => Date.UTC(Number(day.slice(0, 4)), Number(day.slice(5, 7)) - 1, Number(day.slice(8, 10)));
const fromUtc = (ms) => new Date(ms).toISOString().slice(0, 10);

/** "YYYY-MM-DD" + n calendar days. */
export function addDays(day, n) {
  return fromUtc(toUtc(day) + n * DAY_MS);
}

/** Whole calendar days from a to b ("YYYY-MM-DD"). */
export function daysBetween(a, b) {
  return Math.round((toUtc(b) - toUtc(a)) / DAY_MS);
}

/**
 * Turns hours of work into dates. `hoursPerDay` is the focused time given to
 * this work on a working day; `workdays` the weekdays that count (0 = Sunday
 * … 6 = Saturday); `from` the first day ("YYYY-MM-DD").
 *
 * at(hours) → { day, offset } — the calendar day the work hour falls on,
 * and its position as a fraction of calendar days from `from` (for drawing).
 */
export function workCalendar({ hoursPerDay = 4, workdays = [1, 2, 3, 4, 5], from }) {
  const perDay = Number(hoursPerDay) > 0 ? Number(hoursPerDay) : 4;
  const working = new Set(workdays.length ? workdays : [0, 1, 2, 3, 4, 5, 6]);
  const isWorkday = (day) => working.has(new Date(toUtc(day)).getUTCDay());
  // Calendar index of the n-th working day (0-based), cached as it grows.
  const workIndex = [];
  const nthWorkday = (n) => {
    let index = workIndex.length ? workIndex[workIndex.length - 1] + 1 : 0;
    while (workIndex.length <= n) {
      if (isWorkday(addDays(from, index))) workIndex.push(index);
      index += 1;
    }
    return workIndex[n];
  };
  /**
   * `end` = true for a finish time: a task that ends exactly at the close of
   * a day ends on that day, not at the start of the next.
   */
  const at = (hours, { end = false } = {}) => {
    const h = Math.max(0, hours);
    let n = Math.floor(h / perDay);
    let frac = h / perDay - n;
    if (end && frac < EPS && n > 0) {
      n -= 1;
      frac = 1;
    }
    const index = nthWorkday(n);
    return { day: addDays(from, index), offset: index + frac };
  };
  /** Hours of work there is time for from `from` to the end of `day`. */
  const hoursUntil = (day) => {
    const span = daysBetween(from, day);
    let count = 0;
    for (let i = 0; i <= span; i += 1) if (isWorkday(addDays(from, i))) count += 1;
    return count * perDay;
  };
  return { at, hoursUntil, isWorkday, hoursPerDay: perDay };
}

/* ── PERT: how sure the dates are ──────────────────────── */
//
// Each estimate's spread (b − a) / 6 is a standard deviation; the variances
// of tasks done one after another add up, and the total is roughly normal.
// So a finish has a mean (the expected hours) and a sigma, and the date to
// promise is the one with a 90% chance: mean + 1.2816 sigma.

export const PERT_Z90 = 1.2816;

/** The variance of an estimate, ((b − a) / 6)², 0 when there is none. */
export function estimateVariance(estimate) {
  const e = normaliseEstimate(estimate);
  if (!e) return 0;
  const sigma = (e.pessimistic - e.optimistic) / 6;
  return sigma * sigma;
}

/** The standard normal cumulative distribution, P(Z ≤ z) (error < 1e-7). */
export function normalCdf(z) {
  if (!Number.isFinite(z)) return z > 0 ? 1 : 0;
  const t = 1 / (1 + 0.2316419 * Math.abs(z));
  const d = 0.3989422804014327 * Math.exp((-z * z) / 2);
  const tail = d * t * (0.31938153 + t * (-0.356563782 + t * (1.781477937 + t * (-1.821255978 + t * 1.330274429))));
  return z >= 0 ? 1 - tail : tail;
}

/** The chance that work with this mean and sigma (hours) fits in `available` hours. */
export function chanceToFinish(mean, sigma, available) {
  if (!(sigma > EPS)) return mean <= available + EPS ? 1 : 0;
  return normalCdf((available - mean) / sigma);
}

/**
 * Textbook PERT for a network: the variance along the longest path into
 * each task (where two paths tie, the less certain one). The end of the
 * project has the largest of these among the tasks that finish last.
 *
 *   tasks [{ id, variance }]   cpm  Map(id → { es, ef }) from criticalPath
 */
export function pathVariance(tasks = [], edges = [], cpm = new Map()) {
  const own = new Map(tasks.map((t) => [t.id, Math.max(0, Number(t.variance) || 0)]));
  const { order, preds } = topoOrder(tasks, edges);
  const result = new Map();
  for (const id of order) {
    const es = cpm.get(id)?.es ?? 0;
    let best = 0;
    for (const p of preds.get(id)) {
      if (Math.abs((cpm.get(p)?.ef ?? 0) - es) < EPS) best = Math.max(best, result.get(p));
    }
    result.set(id, best + own.get(id));
  }
  return result;
}

/* ── the plan across businesses ────────────────────────── */

/**
 * Everything the Plan (Gantt) screen draws, from the open work of every
 * business. CPM runs per business (a business is one project; there are no
 * prerequisites between businesses). Then either:
 *   mode "solo"      one person does everything, one task at a time, in the
 *                    order soloSchedule picks across all businesses
 *   mode "parallel"  textbook CPM: every task starts at its earliest start,
 *                    as if there were people enough to do them side by side
 *
 *   businesses  [{ id, name, target? }]   (their order is the rank; target
 *               "YYYY-MM-DD" is the day the business should be done by)
 *   projects    [{ id, business, name, target?, kind? }]  (optional: the
 *               critical path is worked out per project, and per business
 *               for its work outside projects; each gets dates and chance)
 *   items       [{ id, business, project?, title, phase, status, estimate, order? }]
 *   dependencies [{ item, dependsOn }]
 *
 * Completed items are left out, and with them the edges to them. Items with
 * no estimate take no time and are counted in `missing`.
 *
 * Each finish also has a PERT sigma (hours), so every business and the whole
 * plan get a 90% date next to the expected one, and a business with a target
 * date gets the chance of being done by it.
 */
export function planSchedule({ businesses = [], projects = [], items = [], dependencies = [], mode = "solo", hoursPerDay = 4, workdays = [1, 2, 3, 4, 5], today }) {
  const open = items.filter((item) => item.status !== "completed");
  const openIds = new Set(open.map((item) => item.id));
  const edges = dependencies.filter((d) => openIds.has(d.item) && openIds.has(d.dependsOn));
  const rank = new Map(businesses.map((b, i) => [b.id, i]));
  const hoursOfItem = (item) => expectedHours(item.estimate) ?? 0;
  const varianceOf = new Map(open.map((item) => [item.id, estimateVariance(item.estimate)]));

  // CPM per project, and per business for its own work outside projects:
  // a project is the unit the critical path is about.
  const businessIds = new Set(businesses.map((b) => b.id));
  const projectIds = new Set(projects.filter((p) => businessIds.has(p.business)).map((p) => p.id));
  const groupOf = (item) => (item.project && projectIds.has(item.project) ? item.project : item.business);
  const groups = [...businesses.map((b) => b.id), ...projectIds];
  const cpm = new Map();
  const lengthByGroup = new Map();
  // The variance of each item's finish: along its longest path (parallel)
  // or of everything done before it and itself (solo, one person in turn).
  const pathVar = new Map();
  for (const group of groups) {
    const tasks = open.filter((item) => businessIds.has(item.business) && groupOf(item) === group).map((item) => ({ id: item.id, hours: hoursOfItem(item) }));
    const ids = new Set(tasks.map((t) => t.id));
    const own = edges.filter((e) => ids.has(e.item));
    const result = criticalPath(tasks, own);
    for (const [id, node] of result.byId) cpm.set(id, node);
    lengthByGroup.set(group, result.length);
    if (mode === "parallel") {
      const paths = pathVariance(tasks.map((t) => ({ id: t.id, variance: varianceOf.get(t.id) })), own, result.byId);
      for (const [id, v] of paths) pathVar.set(id, v);
    }
  }

  // When each item happens, in hours of work from now.
  let timing;
  if (mode === "parallel") {
    timing = new Map(open.map((item) => [item.id, { start: cpm.get(item.id)?.es ?? 0, finish: cpm.get(item.id)?.ef ?? 0 }]));
  } else {
    const tasks = open
      .filter((item) => rank.has(item.business))
      .map((item) => ({
        id: item.id,
        hours: hoursOfItem(item),
        inProgress: item.status === "in_progress",
        rank: rank.get(item.business) * 1e4 + (item.order ?? 0),
      }));
    timing = soloSchedule(tasks, edges, cpm).byId;
    let sum = 0;
    for (const [id] of [...timing].sort((a, b) => a[1].start - b[1].start || a[1].finish - b[1].finish)) {
      sum += varianceOf.get(id) || 0;
      pathVar.set(id, sum);
    }
  }

  const calendar = workCalendar({ hoursPerDay, workdays, from: today });
  const rows = open
    .filter((item) => rank.has(item.business) && timing.has(item.id))
    .map((item) => {
      const node = cpm.get(item.id) || { es: 0, ef: 0, ls: 0, lf: 0, slack: 0, critical: false };
      const { start, finish } = timing.get(item.id);
      const hours = hoursOfItem(item);
      const from = calendar.at(start);
      const to = calendar.at(finish, { end: true });
      return {
        id: item.id,
        business: item.business,
        title: item.title,
        phase: item.phase,
        status: item.status,
        project: item.project && projectIds.has(item.project) ? item.project : null,
        link: item.link || null,
        hours,
        missing: item.estimate == null,
        es: node.es,
        ef: node.ef,
        ls: node.ls,
        lf: node.lf,
        slack: node.slack,
        critical: node.critical,
        start,
        finish,
        sigma: Math.sqrt(pathVar.get(item.id) || 0),
        startDay: from.day,
        endDay: to.day,
        startOffset: from.offset,
        endOffset: hours > 0 ? to.offset : from.offset,
        // How far the item could slip without moving its business's end (parallel view).
        slackEndOffset: mode === "parallel" && node.slack > EPS ? calendar.at(finish + node.slack, { end: true }).offset : null,
      };
    })
    .sort((a, b) => (rank.get(a.business) - rank.get(b.business)) || a.start - b.start || a.es - b.es);

  // The end of a set of rows: its expected hours and its sigma (the least
  // certain of the rows that finish last), and the 90% hours.
  const endOf = (list) => {
    const finish = Math.max(0, ...list.map((row) => row.finish));
    const sigma = Math.max(0, ...list.filter((row) => row.finish > finish - EPS).map((row) => row.sigma));
    return { finish, sigma, finish90: finish + PERT_Z90 * sigma };
  };

  const perBusiness = businesses.map((business) => {
    const mine = rows.filter((row) => row.business === business.id);
    const { finish, sigma, finish90 } = endOf(mine);
    const target = /^\d{4}-\d{2}-\d{2}$/.test(business.target || "") ? business.target : null;
    const available = target ? calendar.hoursUntil(target) : 0;
    return {
      id: business.id,
      name: business.name,
      open: mine.length,
      hours: Math.round(mine.reduce((sum, row) => sum + row.hours, 0) * 10) / 10,
      critical: mine.filter((row) => row.critical).length,
      missing: mine.filter((row) => row.missing).length,
      cpmHours: Math.max(lengthByGroup.get(business.id) || 0, ...projects.filter((p) => p.business === business.id).map((p) => lengthByGroup.get(p.id) || 0)),
      finishDay: mine.length ? calendar.at(finish, { end: true }).day : null,
      finishOffset: calendar.at(finish, { end: true }).offset,
      sigma,
      finish90Day: mine.length ? calendar.at(finish90, { end: true }).day : null,
      finish90Offset: calendar.at(finish90, { end: true }).offset,
      target,
      link: business.link || null,
      // The chance of being done by the end of the target day.
      chance: target && mine.length ? chanceToFinish(finish, sigma, available) : null,
    };
  });
  const perProject = projects
    .filter((project) => projectIds.has(project.id))
    .map((project) => {
      const mine = rows.filter((row) => row.project === project.id);
      const { finish, sigma, finish90 } = endOf(mine);
      const target = /^\d{4}-\d{2}-\d{2}$/.test(project.target || "") ? project.target : null;
      return {
        id: project.id,
        business: project.business,
        name: project.name,
        kind: project.kind || "project",
        open: mine.length,
        hours: Math.round(mine.reduce((sum, row) => sum + row.hours, 0) * 10) / 10,
        critical: mine.filter((row) => row.critical).length,
        missing: mine.filter((row) => row.missing).length,
        cpmHours: lengthByGroup.get(project.id) || 0,
        finishDay: mine.length ? calendar.at(finish, { end: true }).day : null,
        finishOffset: calendar.at(finish, { end: true }).offset,
        sigma,
        finish90Day: mine.length ? calendar.at(finish90, { end: true }).day : null,
        finish90Offset: calendar.at(finish90, { end: true }).offset,
        target,
        chance: target && mine.length ? chanceToFinish(finish, sigma, calendar.hoursUntil(target)) : null,
      };
    });
  const end = endOf(rows);
  return {
    rows,
    businesses: perBusiness,
    projects: perProject,
    totalHours: Math.round(rows.reduce((sum, row) => sum + row.hours, 0) * 10) / 10,
    missing: rows.filter((row) => row.missing).length,
    finishDay: rows.length ? calendar.at(end.finish, { end: true }).day : today,
    sigma: end.sigma,
    finish90Day: rows.length ? calendar.at(end.finish90, { end: true }).day : today,
    days: Math.max(1, Math.ceil(Math.max(0, ...rows.map((row) => row.slackEndOffset ?? row.endOffset), ...perBusiness.map((b) => (b.open ? b.finish90Offset : 0))))),
    calendar,
  };
}

/* ── crashing: what to rush to make a date ─────────────── */
//
// When a business's "done by" date is at risk, shorten its items one step
// at a time, always where an hour saved costs least (the textbook crashing
// rule), until its 90% date fits the target or nothing more can be rushed.
// Every step re-runs the whole plan, so it works the same for "Just me" and
// "Parallel", and an item off the critical path is never paid for.
//
// An item can be rushed down to `crash.hours` at `crash.cost` extra (linear
// in between), or, without that, down to its best case at an unknown cost
// (tried after every item with a known cost).

/** An estimate with the same shape and a new expected time. */
export function scaleEstimate(estimate, hours) {
  const e = normaliseEstimate(estimate);
  const expected = expectedHours(e);
  if (!e || !expected) return e;
  const ratio = Math.max(0, hours) / expected;
  return { optimistic: e.optimistic * ratio, likely: e.likely * ratio, pessimistic: e.pessimistic * ratio };
}

/** How far an item could be rushed: { floor, costPerHour (null = unknown) } or null. */
export function crashRoom(item) {
  const expected = expectedHours(item?.estimate);
  if (!expected || item.status === "completed") return null;
  const set = item.crash && Number.isFinite(Number(item.crash.hours)) ? Math.max(0, Number(item.crash.hours)) : null;
  const floor = set ?? normaliseEstimate(item.estimate).optimistic;
  if (!(floor < expected - EPS)) return null;
  const cost = set != null && item.crash.cost != null && Number.isFinite(Number(item.crash.cost)) ? Number(item.crash.cost) : null;
  return { floor, costPerHour: cost == null ? null : cost / (expected - floor) };
}

/**
 * The cheapest way to get a business, or a project, done by its target with
 * 90% certainty. `input` is what planSchedule takes; `businessId` the id of
 * the business or project to speed up.
 *
 * Returns { steps: [{ id, title, from, to, cost }] (cost null = unknown),
 * cost (the known part), unknown (steps without a cost), before, after,
 * reached } where before/after are { finishDay, finish90Day, chance }.
 */
export function crashPlan(input, businessId, { step = 1, maxSteps = 200 } = {}) {
  const items = input.items.map((item) => ({ ...item }));
  const outcome = () => {
    const plan = planSchedule({ ...input, items });
    const b = plan.businesses.find((x) => x.id === businessId) || plan.projects.find((x) => x.id === businessId);
    return b ? { finishDay: b.finishDay, finish90Day: b.finish90Day, chance: b.chance, target: b.target, plan } : null;
  };
  const first = outcome();
  const summary = (o) => (o ? { finishDay: o.finishDay, finish90Day: o.finish90Day, chance: o.chance } : null);
  if (!first || !first.target) return { steps: [], cost: 0, unknown: 0, before: summary(first), after: summary(first), reached: false };

  const calendar = first.plan.calendar;
  const available = calendar.hoursUntil(first.target);
  // The 90% end in hours of work, read from the rows (offsets are calendar days).
  const end90 = (o) => {
    const mine = o.plan.rows.filter((row) => row.business === businessId || row.project === businessId);
    const finish = Math.max(0, ...mine.map((row) => row.finish));
    const sigma = Math.max(0, ...mine.filter((row) => row.finish > finish - EPS).map((row) => row.sigma));
    return finish + PERT_Z90 * sigma;
  };

  const rooms = new Map();
  for (const item of items) {
    if (item.business !== businessId && item.project !== businessId) continue;
    const room = crashRoom(item);
    if (room) rooms.set(item.id, { ...room, start: expectedHours(item.estimate) });
  }
  const done = new Map();
  let current = first;
  let currentEnd = end90(first);
  for (let n = 0; n < maxSteps && currentEnd > available + EPS; n += 1) {
    let best = null;
    for (const [id, room] of rooms) {
      const item = items.find((x) => x.id === id);
      const now = expectedHours(item.estimate);
      const cut = Math.min(step, now - room.floor);
      if (cut < 0.05) continue;
      const saved = item.estimate;
      item.estimate = scaleEstimate(saved, now - cut);
      const tried = outcome();
      const gain = currentEnd - end90(tried);
      item.estimate = saved;
      if (gain < 0.01) continue;
      // Known costs first, cheapest per hour of the end saved; then unknown.
      const rank = [room.costPerHour == null ? 1 : 0, room.costPerHour == null ? -gain : (room.costPerHour * cut) / gain];
      if (!best || rank[0] < best.rank[0] || (rank[0] === best.rank[0] && rank[1] < best.rank[1] - EPS)) best = { id, cut, rank, now };
    }
    if (!best) break;
    const item = items.find((x) => x.id === best.id);
    item.estimate = scaleEstimate(item.estimate, best.now - best.cut);
    const room = rooms.get(best.id);
    const entry = done.get(best.id) || { id: best.id, title: item.title, from: room.start, to: room.start, cost: room.costPerHour == null ? null : 0 };
    entry.to = Math.round((best.now - best.cut) * 10) / 10;
    if (entry.cost != null) entry.cost = Math.round(room.costPerHour * (room.start - entry.to) * 100) / 100;
    done.set(best.id, entry);
    current = outcome();
    currentEnd = end90(current);
  }
  const steps = [...done.values()];
  return {
    steps,
    cost: Math.round(steps.reduce((sum, s) => sum + (s.cost || 0), 0) * 100) / 100,
    unknown: steps.filter((s) => s.cost == null).length,
    before: summary(first),
    after: summary(current),
    reached: currentEnd <= available + EPS,
    estimates: new Map(steps.map((s) => [s.id, items.find((x) => x.id === s.id).estimate])),
  };
}
