// Calendar dates deliberately use local noon, avoiding UTC/DST day shifts.
export const goalDate = (value) => new Date(`${value}T12:00:00`);
// Old goals stored prose; keep that content as list items without requiring
// a database migration. Only explicit line breaks separate legacy items.
export function goalItems(value) {
  return (Array.isArray(value) ? value : [value]).flatMap((item) => typeof item === "string" ? item.split(/\r?\n/) : []).map((item) => item.trim()).filter(Boolean);
}
export const dateKey = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
export function shiftDate(value, days) {
  const d = goalDate(value); d.setDate(d.getDate() + days); return dateKey(d);
}
export function periodStart(value, cadence, weekStartsOn = "monday") {
  const d = goalDate(value);
  if (cadence === "year") d.setMonth(0, 1);
  else if (cadence === "month") d.setDate(1);
  else d.setDate(d.getDate() - ((d.getDay() - (weekStartsOn === "sunday" ? 0 : 1) + 7) % 7));
  return dateKey(d);
}
export function nextPeriod(start, cadence) {
  const d = goalDate(start);
  if (cadence === "year") d.setFullYear(d.getFullYear() + 1);
  else if (cadence === "month") d.setMonth(d.getMonth() + 1);
  else d.setDate(d.getDate() + 7);
  return dateKey(d);
}
export const periodEnd = (start, cadence) => shiftDate(nextPeriod(start, cadence), -1);
export function periodLabel(start, cadence) {
  const d = goalDate(start);
  if (cadence === "year") return String(d.getFullYear());
  if (cadence === "month") return d.toLocaleDateString(undefined, { month: "long", year: "numeric" });
  const format = (v) => goalDate(v).toLocaleDateString(undefined, { month: "short", day: "numeric" });
  return `${format(start)} – ${format(periodEnd(start, "week"))}, ${goalDate(shiftDate(start, 3)).getFullYear()}`;
}
export function reviewsOn(date) {
  const d = goalDate(date), next = goalDate(shiftDate(date, 1)), out = [];
  if (d.getDay() === 0) out.push("week");
  if (next.getMonth() !== d.getMonth()) out.push("month");
  if (next.getFullYear() !== d.getFullYear()) out.push("year");
  return out;
}
export function reviewPeriods(date, cadence, weekStartsOn = "monday") {
  // Sunday-start calendars review the week just ended and plan the week
  // starting today. Monday-start calendars plan the following Monday.
  let current = periodStart(date, cadence, weekStartsOn);
  if (cadence === "week" && weekStartsOn === "sunday" && goalDate(date).getDay() === 0) current = shiftDate(current, -7);
  return { current, next: nextPeriod(current, cadence) };
}
export function goalInPeriod(goal, start, cadence, weekStartsOn) {
  return goal.cadence === cadence && periodStart(goal.periodStart, cadence, weekStartsOn) === periodStart(start, cadence, weekStartsOn);
}
export const compareGoals = (a, b) => a.priority - b.priority || a.order - b.order || String(a._id).localeCompare(String(b._id));
// Ranks are local to a priority group; orders from a different group must
// never influence insertion (a high-priority item can have any order).
export function goalOrderAt(list, target, after = false) {
  const peers = list.filter((g) => g.priority === target.priority).sort(compareGoals);
  const index = peers.findIndex((g) => g._id === target._id);
  const neighbor = peers[index + (after ? 1 : -1)];
  return neighbor ? (target.order + neighbor.order) / 2 : target.order + (after ? 1 : -1);
}
export const GOAL_HELP = [
  ["Outcome", "What do I want to achieve?"],
  ["Purpose", "Why does it matter?"],
  ["Metric", "How do I measure success?"],
  ["Deadline", "By when?"],
  ["Action", "What will I consistently do to achieve it?"],
];
export const CYCLE = [["Reflect", "Evaluate previous progress"], ["Capture", "Collect tasks and commitments"], ["Prioritize", "Decide what matters most"], ["Schedule", "Allocate your time"], ["Execute", "Follow the plan"], ["Review", "Adjust based on reality"]];

// Goals ↔ areas and projects. A goal may be an area's objective (`area`) or
// personal (no area). Projects serve goals (`ProjectMilestone.servesGoal`),
// never the other way round, so a goal's progress is derived from the
// projects that serve it and is never stored. With no project serving it, a
// goal is ticked by hand as before (`manual: true`).
const sameId = (a, b) => a != null && b != null && String(a?._id ?? a) === String(b?._id ?? b);
export const goalsOfArea = (goals, areaId) => (goals || []).filter((g) => sameId(g.area, areaId));
export const projectsServing = (goal, projects) => (projects || []).filter((p) => sameId(p.servesGoal, goal?._id));
export function goalProgress(goal, projects) {
  const serving = projectsServing(goal, projects);
  const measure = measureProgress(goal);
  const done = serving.filter((p) => p.status === "completed").length;
  // A goal with a number to reach (Goal.measure) is as far along as that number; its projects still show.
  if (measure) return { manual: false, total: serving.length, done, percent: measure.percent, measure };
  if (!serving.length) return { manual: true, total: 0, done: 0, percent: goal?.completed ? 100 : 0 };
  return { manual: false, total: serving.length, done, percent: Math.round((done / serving.length) * 100) };
}

// A goal's number (Goal.measure): a target and where today's value comes from.
//   typed   written in by hand (measure.value)
//   timer   focus hours from the timer in the goal's period: the goal's area only, or all of them
//   studio  one of the figures of the movez-studio organization linked to the goal's area
//           (header figures such as "Paying users" or website visits, or Studio's own counts)
// The server works out timer and studio values when it lists goals (`goal.measured`: { value, error? }).
export const MEASURE_SOURCES = [
  { key: "typed", label: "Typed in" },
  { key: "timer", label: "Timer hours" },
  { key: "studio", label: "Movez-Studio" },
];
/** { value, target, label, percent, error } for a goal with a target, else null. */
export function measureProgress(goal) {
  const m = goal?.measure;
  if (!m || !(Number(m.target) > 0)) return null;
  const raw = m.source === "typed" ? m.value : goal.measured?.value;
  const value = raw == null || !Number.isFinite(Number(raw)) ? null : Number(raw);
  const percent = value == null ? 0 : Math.max(0, Math.min(100, Math.round((value / Number(m.target)) * 100)));
  return { value, target: Number(m.target), label: m.label || "", percent, error: m.source === "typed" ? "" : goal.measured?.error || "" };
}
const compact = (n) => (Math.abs(n) >= 10000 ? new Intl.NumberFormat(undefined, { notation: "compact", maximumFractionDigits: 1 }).format(n) : new Intl.NumberFormat(undefined, { maximumFractionDigits: 1 }).format(n));
/** "320 / 500 paying users", or "2/3 projects". */
export function progressText(progress) {
  if (!progress || progress.manual) return "";
  if (progress.measure) {
    const { value, target, label } = progress.measure;
    return `${value == null ? "–" : compact(value)} / ${compact(target)}${label ? ` ${label}` : ""}`;
  }
  return `${progress.done}/${progress.total} projects`;
}
