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

/** The ideas that are planned and still have open work. */
export function activeIdeasOf(ideas = [], items = []) {
  const byIdea = new Map();
  for (const item of items) {
    if (!item.idea) continue;
    if (!byIdea.has(item.idea)) byIdea.set(item.idea, []);
    byIdea.get(item.idea).push(item);
  }
  return ideas.filter((idea) => ideaStateOf(idea, byIdea.get(idea.id) || []) === "active");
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
