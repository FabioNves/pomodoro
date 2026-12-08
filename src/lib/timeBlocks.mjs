// Calendar dates stay as local YYYY-MM-DD values. UTC arithmetic here avoids
// changing the wall-clock schedule when a week crosses daylight saving time.
export function validBlockDate(value) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value || "")) return false;
  const date = new Date(`${value}T00:00:00Z`);
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

export function shiftBlockDate(date, days) {
  const next = new Date(`${date}T00:00:00Z`);
  next.setUTCDate(next.getUTCDate() + days);
  return next.toISOString().slice(0, 10);
}

export function blockWeekday(date) {
  return new Date(`${date}T00:00:00Z`).getUTCDay();
}

export function blockOccursOn(block, date) {
  if (date < block.startDate) return false;
  if (block.repeat === "once") return date === block.startDate;
  if (block.endDate && date > block.endDate) return false;
  return block.repeat === "daily" || (block.repeat === "weekly" && block.weekdays.includes(blockWeekday(date)));
}

// Include yesterday's occurrences so overnight blocks continue into the first
// visible day, even when their start belongs to the previous week.
export function timeBlockSegments(blocks, firstDate, count = 7) {
  const days = Array.from({ length: count }, () => []);
  if (!validBlockDate(firstDate)) return days;
  for (let day = -1; day < count; day++) {
    const date = shiftBlockDate(firstDate, day);
    for (const block of blocks) {
      if (!blockOccursOn(block, date)) continue;
      const end = block.startMinute + block.durationMinutes;
      const segment = { block, occurrenceDate: date };
      if (day >= 0) days[day].push({ ...segment, start: block.startMinute, end: Math.min(end, 1440) });
      if (end > 1440 && day + 1 < count) days[day + 1].push({ ...segment, start: 0, end: end - 1440, continued: true });
    }
  }
  return days;
}
