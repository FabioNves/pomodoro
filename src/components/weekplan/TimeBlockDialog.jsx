"use client";

import React, { useState } from "react";
import ModalShell from "@/components/planner/ModalShell";
import { timeBlockSchema } from "@/lib/timeBlockSchema.mjs";
import { blockWeekday } from "@/lib/timeBlocks.mjs";
import { minutesToTime } from "./WeekPlanShared";

const COLORS = ["#3b82f6", "#8b5cf6", "#ec4899", "#f59e0b", "#10b981", "#64748b"];
const WEEKDAYS = [[1, "Mon"], [2, "Tue"], [3, "Wed"], [4, "Thu"], [5, "Fri"], [6, "Sat"], [0, "Sun"]];
const inputClass = "mt-1 w-full h-10 px-3 rounded-lg border border-edge bg-surface-2 text-sm text-fg";
const toMinute = (value) => value ? Number(value.slice(0, 2)) * 60 + Number(value.slice(3, 5)) : NaN;

export default function TimeBlockDialog({ block, date, startMinute = 540, durationMinutes = 60, onSave, onDelete, onClose }) {
  const [title, setTitle] = useState(block?.title || "");
  const [location, setLocation] = useState(block?.location || "");
  const [color, setColor] = useState(block?.color || COLORS[0]);
  const [startDate, setStartDate] = useState(block?.startDate || date);
  const [start, setStart] = useState(minutesToTime(block?.startMinute ?? startMinute));
  const [end, setEnd] = useState(minutesToTime(((block?.startMinute ?? startMinute) + (block?.durationMinutes ?? durationMinutes)) % 1440));
  const [repeat, setRepeat] = useState(block?.repeat || "once");
  const [weekdays, setWeekdays] = useState(block?.weekdays?.length ? block.weekdays : [blockWeekday(date)]);
  const [endDate, setEndDate] = useState(block?.endDate || "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [confirmDelete, setConfirmDelete] = useState(false);
  const overnight = start && end && toMinute(end) <= toMinute(start);

  const submit = async (e) => {
    e.preventDefault();
    const duration = (toMinute(end) - toMinute(start) + 1440) % 1440 || 1440;
    const parsed = timeBlockSchema.safeParse({ title, location, color, startDate, startMinute: toMinute(start), durationMinutes: duration, repeat, weekdays, endDate: repeat === "once" ? "" : endDate });
    if (!parsed.success) { setError(parsed.error.issues[0].message); return; }
    setBusy(true);
    setError("");
    try { await onSave(parsed.data, block?._id); onClose(); }
    catch (err) { setError(err.message); setBusy(false); }
  };
  const remove = async () => {
    setBusy(true);
    setError("");
    try { await onDelete(block._id); onClose(); }
    catch (err) { setError(err.message); setBusy(false); }
  };

  return (
    <ModalShell open title={block ? "Edit time block" : "Add a time block"} subtitle="Where you’ll be, with tasks planned inside." onClose={() => { if (!busy) onClose(); }}>
      <form onSubmit={submit} className="p-5 space-y-4">
        <fieldset disabled={busy} className="space-y-4 disabled:opacity-60">
          <label className="block text-xs text-fg-muted">Name
            <input autoFocus required maxLength={200} value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Work, classes, at home…" className={inputClass} />
          </label>
          <label className="block text-xs text-fg-muted">Location (optional)
            <input maxLength={300} value={location} onChange={(e) => setLocation(e.target.value)} placeholder="Office, campus, room…" className={inputClass} />
          </label>
          <div className="space-y-2">
            <span className="text-xs text-fg-muted">Color</span>
            <div className="flex items-center gap-2 flex-wrap">
              {COLORS.map((value) => <button key={value} type="button" aria-label={`Color ${value}`} aria-pressed={color === value} onClick={() => setColor(value)} className={`w-8 h-8 rounded-full border-2 ${color === value ? "border-fg ring-2 ring-offset-2 ring-focus" : "border-transparent"}`} style={{ backgroundColor: value }} />)}
              <input aria-label="Custom color" type="color" value={color} onChange={(e) => setColor(e.target.value)} className="w-9 h-9 cursor-pointer" />
            </div>
          </div>
          <label className="block text-xs text-fg-muted">Schedule
            <select value={repeat} onChange={(e) => setRepeat(e.target.value)} className={inputClass}>
              <option value="once">One time</option>
              <option value="daily">Cycle · every day</option>
              <option value="weekly">Cycle · selected weekdays</option>
            </select>
          </label>
          <label className="block text-xs text-fg-muted">{repeat === "once" ? "Date" : "Starts on"}
            <input type="date" required value={startDate} onChange={(e) => setStartDate(e.target.value)} className={inputClass} />
          </label>
          <div className="grid grid-cols-2 gap-3">
            <label className="text-xs text-fg-muted">Start time<input type="time" required step="60" value={start} onChange={(e) => setStart(e.target.value)} className={inputClass} /></label>
            <label className="text-xs text-fg-muted">End time<input type="time" required step="60" value={end} onChange={(e) => setEnd(e.target.value)} className={inputClass} /></label>
          </div>
          {overnight ? <p className="text-xs text-fg-subtle">Ends the next day.</p> : null}
          {repeat === "weekly" ? <div className="flex flex-wrap gap-1" role="group" aria-label="Repeat on weekdays">
            {WEEKDAYS.map(([day, label]) => <button key={day} type="button" aria-pressed={weekdays.includes(day)} onClick={() => setWeekdays((days) => days.includes(day) ? days.filter((d) => d !== day) : [...days, day])} className={`rounded-lg px-2.5 py-2 text-xs border ${weekdays.includes(day) ? "border-primary bg-primary-soft text-fg" : "border-edge text-fg-muted"}`}>{label}</button>)}
          </div> : null}
          {repeat !== "once" ? <label className="block text-xs text-fg-muted">Repeat until (optional)
            <input type="date" min={startDate} value={endDate} onChange={(e) => setEndDate(e.target.value)} className={inputClass} />
          </label> : null}
          {block?.repeat !== "once" && block ? <p className="text-xs text-fg-subtle">Changes apply to the entire cycle. Tasks inside it stay unchanged.</p> : null}
          {error ? <p role="alert" className="text-sm text-red-500">{error}</p> : null}
          <div className="flex gap-2">
            <button type="submit" className="flex-1 rounded-full bg-primary text-primary-fg py-2 text-sm font-semibold">{busy ? "Saving…" : block ? "Save changes" : "Add time block"}</button>
            {block ? <button type="button" onClick={() => setConfirmDelete(true)} className="rounded-lg border border-edge px-3 text-sm text-fg-muted">Delete</button> : null}
          </div>
          {confirmDelete ? <div className="rounded-lg border border-edge p-3 space-y-2">
            <p className="text-sm text-fg">{block.repeat === "once" ? "Delete this time block?" : "Delete the entire repeating cycle?"} Tasks will stay in place.</p>
            <button type="button" onClick={remove} className="text-sm text-red-500 mr-4">Delete {block.repeat === "once" ? "block" : "cycle"}</button>
            <button type="button" onClick={() => setConfirmDelete(false)} className="text-sm text-fg-muted">Keep it</button>
          </div> : null}
        </fieldset>
      </form>
    </ModalShell>
  );
}
