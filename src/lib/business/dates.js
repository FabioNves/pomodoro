// Date helpers for the Operations screens (shared with the browser). Days
// are "YYYY-MM-DD" strings in the user's own time zone; the arithmetic on
// them lives in engine.js (addDays, daysBetween, workCalendar).

/** Today (+ offsetDays) as "YYYY-MM-DD" in the user's own time zone. */
export function localDay(offsetDays = 0) {
  const d = new Date();
  d.setDate(d.getDate() + offsetDays);
  const pad = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

const at = (day) => new Date(`${day}T12:00:00`);

/** "17 Dec" */
export function shortDate(day) {
  return day ? at(day).toLocaleDateString(undefined, { day: "numeric", month: "short" }) : "";
}

/** "Wed 17 Dec" */
export function weekdayDate(day) {
  return day ? at(day).toLocaleDateString(undefined, { weekday: "short", day: "numeric", month: "short" }) : "";
}
