// Movez-Studio checks as PomoDRIVE shows them (read only): a person's step in a
// Studio process that comes back on a rhythm ("Check Runs, every Monday at
// 09:30"). They come from Studio's status feed (orgs[].checks, see movez-studio
// src/app/api/v1/status/route.ts), with the rule itself, so their dates show on
// the calendar and the area page before Studio starts that day's check run.
// The rule is Studio's (src/lib/processes/repeat.ts there); keep fallsOn() the
// same as Studio's. Nothing is stored here. Shared with the browser.
//
// A check: { processId, code, process, stepId, stepName, time ("15 min"),
//   repeat: { every: day|week|2weeks|month, day, time "HH:MM", timezone, from },
//   words, who: [names] (the admins when nobody has the role), mine,
//   done: ["YYYY-MM-DD"] (dates already done, in the rule's timezone),
//   where: { label, href } | null, url }

const DEFAULT_TZ = "Europe/Berlin";
const pad = (n) => String(n).padStart(2, "0");
export const ymdOf = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const addDays = (ymd, n) => new Date(Date.parse(`${ymd}T12:00:00Z`) + n * 864e5).toISOString().slice(0, 10);

/** Does the rule fall on this date (in its own timezone)? The same as Studio's fallsOn. */
export function fallsOn(r, ymd) {
  if (!r) return false;
  const d = new Date(`${ymd}T12:00:00Z`);
  if (r.every === "day") return true;
  if (r.every === "month") return d.getUTCDate() === (r.day || 1);
  if (d.getUTCDay() !== (r.day ?? 1)) return false;
  if (r.every === "week") return true;
  const weeks = Math.round((Date.parse(`${ymd}T12:00:00Z`) - Date.parse(`${r.from || "2026-01-05"}T12:00:00Z`)) / (7 * 864e5));
  return weeks % 2 === 0;
}

/** Minutes a zone is ahead of UTC at an instant. */
function offsetMinutes(tz, ms) {
  try {
    const p = Object.fromEntries(
      new Intl.DateTimeFormat("en-GB", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" })
        .formatToParts(new Date(ms))
        .map((x) => [x.type, x.value]),
    );
    return (Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute) - Math.floor(ms / 6e4) * 6e4) / 6e4;
  } catch {
    return 0;
  }
}

/** "HH:MM" on a date in Studio's timezone, as this device's local { date, minute }. */
export function localStart(ymd, time, tz = DEFAULT_TZ) {
  const [y, m, d] = ymd.split("-").map(Number);
  const [h, mi] = String(time || "09:00").split(":").map(Number);
  const guess = Date.UTC(y, m - 1, d, h || 0, mi || 0);
  const at = new Date(guess - offsetMinutes(tz, guess) * 6e4);
  return { date: ymdOf(at), minute: at.getHours() * 60 + at.getMinutes(), at };
}

/** A step's time ("15 min", "1 h", "30–45 min") as minutes on the calendar: 30 when it says nothing. */
export function minutesOfStepTime(text) {
  const s = String(text || "").toLowerCase();
  const n = Number((s.match(/(\d+(?:[.,]\d+)?)/) || [])[1]?.replace(",", "."));
  if (!n) return 30;
  const hours = /\d\s*(h|hr|hrs|hour|hours)\b/.test(s) && !/min/.test(s);
  const mins = hours ? n * 60 : n;
  return Math.min(Math.max(Math.round(mins / 15) * 15, 15), 240);
}

/** The checks to show this account: its own (a role nobody has is the admins'). Each with its org. */
export function checksOf(orgs = [], { orgId = null } = {}) {
  return (orgs || [])
    .filter((o) => !orgId || o.id === orgId)
    .flatMap((org) => (Array.isArray(org.checks) ? org.checks : []).filter((c) => c?.repeat && c.mine).map((check) => ({ check, org })));
}

/** The open check run for a date in Studio's feed (the watcher names it "Check · <process> · <date>"), or null. */
export function runOfCheck(org, check, ymd, today = ymdOf(new Date())) {
  const runs = (org?.processes || []).filter((r) => r.processId === check.processId && r.check && (!r.stepId || r.stepId === check.stepId));
  return runs.find((r) => String(r.title || "").endsWith(ymd)) || (ymd <= today ? runs[0] || null : null);
}

/**
 * Every occurrence from `from` to `to` (local "YYYY-MM-DD", both included):
 * [{ key, check, org, date, minute, duration, run }], by date and time.
 */
export function checkOccurrences(list, from, to, today = ymdOf(new Date())) {
  const out = [];
  for (const { check, org } of list) {
    const r = check.repeat, tz = r.timezone || DEFAULT_TZ;
    // Studio's dates a day either side, since a far timezone can move one across midnight.
    for (let ymd = addDays(from, -1); ymd <= addDays(to, 1); ymd = addDays(ymd, 1)) {
      if (!fallsOn(r, ymd)) continue;
      const { date, minute } = localStart(ymd, r.time, tz);
      if (date < from || date > to) continue;
      const done = (check.done || []).includes(ymd);
      out.push({ key: `${org.id}:${check.processId}:${check.stepId}:${ymd}`, check, org, date, studioDate: ymd, minute, duration: minutesOfStepTime(check.time), done, run: done ? null : runOfCheck(org, check, ymd, today) });
    }
  }
  return out.sort((a, b) => (a.date === b.date ? a.minute - b.minute : a.date < b.date ? -1 : 1));
}

/**
 * The next occurrence of each check from today on (within 70 days), with `open`: the check run open now, if any
 * (today's, or one still open from an earlier date: it waits for you before the next one does).
 */
export function nextOccurrences(list, today = ymdOf(new Date())) {
  // A date already ticked (early, from the calendar) isn't next any more.
  const all = checkOccurrences(list, today, addDays(today, 70), today).filter((o) => !o.done);
  const seen = new Set();
  return all.filter((o) => {
    const k = `${o.org.id}:${o.check.processId}:${o.check.stepId}`;
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  }).map((o) => ({ ...o, open: o.run || runOfCheck(o.org, o.check, today, today) }));
}

/** What Done sends for an occurrence: its run's step under way, else the check's date (Studio starts that run). */
export function doneTarget(occ) {
  const run = occ.run || occ.open;
  if (run?.stepId && run.mine && run.state !== "running") return { runId: run.id, stepId: run.stepId };
  return { orgId: occ.org.id, processId: occ.check.processId, stepId: occ.check.stepId, date: occ.studioDate };
}

const WEEKDAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const ord = (n) => `${n}${n % 10 === 1 && n !== 11 ? "st" : n % 10 === 2 && n !== 12 ? "nd" : n % 10 === 3 && n !== 13 ? "rd" : "th"}`;
/** The rule in words, as Studio says it ("Every Monday at 09:30"), when the feed sent none. */
export function repeatWords(r) {
  if (!r) return "";
  const at = `at ${r.time}`;
  if (r.every === "day") return `Every day ${at}`;
  if (r.every === "month") return `On the ${ord(r.day || 1)} of every month ${at}`;
  return `${r.every === "2weeks" ? "Every other" : "Every"} ${WEEKDAYS[r.day ?? 1]} ${at}`;
}

/** "Mon 28 Dec" for a local date. */
export const dayLabel = (ymd) => new Date(`${ymd}T12:00:00`).toLocaleDateString(undefined, { weekday: "short", day: "numeric", month: "short" });
export const timeLabel = (minute) => `${pad(Math.floor(minute / 60))}:${pad(minute % 60)}`;
