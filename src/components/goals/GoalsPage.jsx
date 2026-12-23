"use client";
import React, { useState } from "react";
import ModalShell from "@/components/planner/ModalShell";
import CalendarPicker from "@/components/ui/CalendarPicker";
import HelpPopover from "@/components/ui/HelpPopover";
import GoalActions from "./GoalActions";
import GoalItemList from "./GoalItemList";
import { AreaChip, AreaPicker, GoalProgress, MeasureFields } from "./GoalLinks";
import { CYCLE, GOAL_HELP, goalItems, goalProgress, compareGoals, dateKey, goalDate, goalInPeriod, goalOrderAt, nextPeriod, periodEnd, periodLabel, periodStart, shiftDate } from "@/lib/goals.mjs";

export const inputClass = "w-full rounded-xl border border-edge bg-surface px-3 py-2 text-sm text-fg focus:outline-none focus:ring-2 focus:ring-primary/40";
export const buttonClass = "rounded-lg border border-edge px-3 py-2 text-sm font-medium hover:bg-surface-hover disabled:opacity-40";
export const primaryClass = "rounded-lg bg-primary px-4 py-2 text-sm font-semibold text-primary-fg hover:bg-primary-hover disabled:opacity-40";
export const cadenceName = { year: "Yearly", month: "Monthly", week: "Weekly" };

export function GoalEditor({ initial, weekStartsOn, projects = [], onSave, onDelete, onClose }) {
  const [form, setForm] = useState(() => ({ ...initial, purpose: goalItems(initial.purpose).length ? goalItems(initial.purpose) : [""], action: goalItems(initial.action).length ? goalItems(initial.action) : [""] }));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const update = (key, value) => setForm((f) => ({ ...f, [key]: value }));
  async function submit(e) {
    e.preventDefault(); setBusy(true); setError("");
    // Only the measure's own keys are sent (a loaded goal also carries `measured`, today's value from the server).
    const { measured: _measured, ...rest } = form; void _measured;
    const measure = form.measure ? { source: form.measure.source, label: form.measure.label || "", target: form.measure.target, value: form.measure.value ?? null, figure: form.measure.figure || "", scope: form.measure.scope || "area" } : null;
    try { await onSave({ ...rest, measure, purpose: goalItems(form.purpose), action: goalItems(form.action), id: form._id, area: form.area ? String(form.area._id ?? form.area) : null, periodStart: periodStart(form.periodStart, form.cadence, weekStartsOn) }); onClose(); }
    catch (e) { setError(e.message); } finally { setBusy(false); }
  }
  return <ModalShell open title={form._id ? "Edit goal" : "Goal template"} onClose={busy ? undefined : onClose} size="lg" headerRight={<HelpPopover label="Goal template help" title="Goal template guide"><table className="w-full text-sm text-left border border-edge rounded-xl"><thead><tr className="bg-surface-hover"><th className="p-2">Element</th><th className="p-2">Question</th></tr></thead><tbody>{GOAL_HELP.map(([element, question]) => <tr key={element} className="border-t border-edge"><th className="p-2">{element}</th><td className="p-2 text-fg-muted">{question}</td></tr>)}</tbody></table></HelpPopover>}>
    <form className="p-5 space-y-4" onSubmit={submit}>
      <div className="grid grid-cols-2 gap-3">
        <label className="text-sm font-medium">Goal type<select aria-label="Goal type" className={`${inputClass} mt-1`} value={form.cadence} onChange={(e) => { const cadence = e.target.value; const start = periodStart(form.periodStart, cadence, weekStartsOn); setForm({ ...form, cadence, periodStart: start, deadline: periodEnd(start, cadence) }); }}>{Object.entries(cadenceName).map(([v, n]) => <option key={v} value={v}>{n}</option>)}</select></label>
        <div className="text-sm font-medium"><span>{form.cadence === "year" ? "Year" : form.cadence === "month" ? "Month" : "Week"}</span><CalendarPicker label={form.cadence === "year" ? "Year" : form.cadence === "month" ? "Month" : "Week"} mode={form.cadence} weekStartsOn={weekStartsOn} className="mt-1" value={form.periodStart} disabled={busy} onChange={(start) => setForm({ ...form, periodStart: start, deadline: periodEnd(start, form.cadence) })} /></div>
      </div>
      {[["outcome", "Goal", "What do I want to achieve?", 200], ["purpose", "Why", "Why does it matter?", 4000], ["metric", "Success criteria", "How do I measure success?", 2000], ["deadline", "Deadline", "By when?"], ["action", "Recurring actions", "What will I consistently do to achieve it?", 4000]].map(([key, label, placeholder, max]) => key === "purpose" || key === "action" ? <GoalItemList key={key} label={label} itemLabel={key === "purpose" ? "Reason" : "Action"} value={form[key]} onChange={(items) => update(key, items)} placeholder={placeholder} disabled={busy} /> : key === "deadline" ? <div key={key} className="text-sm font-semibold"><span>{label}</span><CalendarPicker label="Deadline" className="mt-1 rounded-full" weekStartsOn={weekStartsOn} min={periodStart(form.periodStart, form.cadence, weekStartsOn)} value={form.deadline} disabled={busy} onChange={(date) => update("deadline", date)} /></div> : <label key={key} className="block text-sm font-semibold">{label}<input className={`${inputClass} mt-1 rounded-full`} type="text" required={key === "outcome"} maxLength={max} placeholder={placeholder} value={form[key] || ""} onChange={(e) => update(key, e.target.value)} /></label>)}
      <div className="grid sm:grid-cols-2 gap-3"><div className="text-sm font-medium"><span>Area</span><AreaPicker value={form.area} onChange={(area) => update("area", area)} projects={projects} disabled={busy} /></div>
      <label className="block text-sm font-medium">Priority<select className={`${inputClass} mt-1`} value={form.priority} onChange={(e) => update("priority", Number(e.target.value))}><option value={1}>1 · High</option><option value={2}>2 · Medium</option><option value={3}>3 · Low</option></select></label></div>
      <MeasureFields value={form.measure || null} onChange={(measure) => update("measure", measure)} area={form.area} disabled={busy} />
      <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={!!form.completed} onChange={(e) => update("completed", e.target.checked)} className="accent-primary" />Goal achieved</label>
      {error && <p role="alert" className="text-sm text-red-500">{error}</p>}
      <div className="flex justify-end gap-2 pt-2">
        {form._id && <button type="button" disabled={busy} className={`${buttonClass} mr-auto text-red-500`} onClick={async () => { if (!window.confirm("Delete this goal?")) return; setBusy(true); try { await onDelete(form._id); onClose(); } catch (e) { setError(e.message); } finally { setBusy(false); } }}>Delete</button>}
        <button type="button" disabled={busy} className={buttonClass} onClick={onClose}>Cancel</button><button disabled={busy} className={primaryClass}>{busy ? "Saving…" : "Save goal"}</button>
      </div>
    </form>
  </ModalShell>;
}

export const newGoal = (start, cadence) => ({ outcome: "", purpose: [], metric: "", action: [], deadline: periodEnd(start, cadence), cadence, periodStart: start, priority: 2, order: Date.now(), completed: false, measure: null });

export function ReviewTasks({ date, reviews, onOpen, onToggleDone, cadences }) {
  const [busy, setBusy] = useState("");
  return <div className="space-y-1">{cadences.map((cadence) => {
    const saved = reviews.find((r) => r.date === date && r.cadence === cadence);
    const done = !!saved?.completed;
    const toggle = async (e) => {
      e.stopPropagation();
      if (busy) return;
      setBusy(cadence);
      try { await onToggleDone({ date, cadence, completed: !done }); }
      catch (err) { window.alert(err.message || "Could not update this planning session."); }
      finally { setBusy(""); }
    };
    return <div key={cadence} className={`flex items-center gap-1.5 w-full text-xs rounded-lg border px-2 py-1.5 ${done ? "border-success/30 bg-success-soft text-success" : "border-primary/25 bg-primary-soft text-primary hover:border-primary"}`}>
      {onToggleDone ? <input type="checkbox" className="accent-primary shrink-0" checked={done} disabled={busy === cadence} aria-label={`Mark ${cadenceName[cadence].toLowerCase()} planning ${done ? "not done" : "done"}`} onChange={toggle} onClick={(e) => e.stopPropagation()} onMouseDown={(e) => e.stopPropagation()} /> : <span aria-hidden="true">{done ? "✓" : "↻"}</span>}
      <button type="button" onClick={() => onOpen({ date, cadence })} className={`min-w-0 flex-1 truncate text-left ${done ? "line-through" : ""}`}>{cadenceName[cadence]} planning{saved && !done ? " · Draft" : ""}</button>
    </div>;
  })}</div>;
}

export default function GoalsPage({ store, weekStartsOn, projects = [], milestones = [], onEdit, onOpen, onReview, onCalendar }) {
  const today = dateKey(new Date());
  const [year, setYear] = useState(new Date().getFullYear());
  const [cadence, setCadence] = useState("year");
  const [view, setView] = useState("list");
  const [month, setMonth] = useState(String(new Date().getMonth()));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const periods = [];
  if (cadence === "year") periods.push(`${year}-01-01`);
  else if (cadence === "month") for (let m = 1; m <= 12; m++) periods.push(`${year}-${String(m).padStart(2, "0")}-01`);
  else {
    let start = periodStart(`${year}-01-01`, "week", weekStartsOn);
    for (let i = 0; i < 54; i++, start = shiftDate(start, 7)) {
      const mid = goalDate(shiftDate(start, 3));
      if (mid.getFullYear() === year && (month === "all" || mid.getMonth() === Number(month))) periods.push(start);
    }
  }
  const filtered = store.goals.filter((g) => periods.some((p) => goalInPeriod(g, p, cadence, weekStartsOn))).sort(compareGoals);
  const run = async (fn) => { if (busy) return; setBusy(true); setError(""); try { await fn(); } catch (e) { setError(e.message); } finally { setBusy(false); } };
  function drop(e, start, before) {
    e.preventDefault(); e.stopPropagation();
    const goal = store.goals.find((g) => g._id === e.dataTransfer.getData("application/x-pomo-goal"));
    if (!goal || goal._id === before?._id) return;
    const list = store.goals.filter((g) => g._id !== goal._id && goalInPeriod(g, start, cadence, weekStartsOn)).sort(compareGoals);
    const peers = list.filter((g) => g.priority === goal.priority);
    const order = before ? goalOrderAt(list, before) : (peers.at(-1)?.order || 0) + 1;
    run(() => store.save({ id: goal._id, cadence, periodStart: start, deadline: goalInPeriod(goal, start, cadence, weekStartsOn) ? goal.deadline : periodEnd(start, cadence), priority: before?.priority || goal.priority, order }));
  }
  function row(goal, start, index, list) {
    return <div key={goal._id} draggable={!busy} onDragStart={(e) => { e.dataTransfer.setData("application/x-pomo-goal", goal._id); e.dataTransfer.effectAllowed = "move"; }} onDragOver={(e) => e.preventDefault()} onDrop={(e) => drop(e, start, goal)} onClick={(e) => { if (!e.target.closest("button, input, select, a, [role=menu]")) onOpen(goal); }} className="group flex cursor-pointer items-start gap-3 rounded-xl border border-edge bg-surface p-3 hover:border-primary/40">
      <span className="text-fg-subtle cursor-grab pt-1" aria-hidden="true">⠿</span>
      <input type="checkbox" className="mt-1 accent-primary" aria-label={`Complete ${goal.outcome}`} checked={goal.completed} disabled={busy} onChange={(e) => run(() => store.save({ id: goal._id, completed: e.target.checked }))} />
      <button type="button" aria-label={`View ${goal.outcome}`} onClick={() => onOpen(goal)} className="min-w-0 flex-1 text-left"><span className={`block text-sm font-semibold break-words ${goal.completed ? "line-through text-fg-subtle" : "text-fg"}`}>{goal.outcome}</span>{goal.metric && <span className="block mt-1 text-xs text-fg-muted break-words">{goal.metric}</span>}<span className="flex flex-wrap items-center gap-x-2 gap-y-1 mt-1 text-xs text-fg-subtle"><span>Due {goal.deadline}</span><AreaChip goal={goal} projects={projects} /><GoalProgress progress={goalProgress(goal, milestones)} /></span></button>
      <div className="flex shrink-0 flex-col items-end gap-1"><div className="flex items-center gap-1"><select aria-label={`Priority for ${goal.outcome}`} className="bg-surface text-xs border border-edge rounded-md p-1" disabled={busy} value={goal.priority} onChange={(e) => run(() => store.save({ id: goal._id, priority: Number(e.target.value) }))}><option value={1}>High</option><option value={2}>Medium</option><option value={3}>Low</option></select><GoalActions goal={goal} onEdit={onEdit} disabled={busy} /></div><div className="flex gap-2"><button title="Move up" aria-label={`Move ${goal.outcome} up`} disabled={busy || index === 0} className="text-xs disabled:opacity-25 p-1" onClick={() => run(() => store.save({ id: goal._id, priority: list[index - 1].priority, order: goalOrderAt(list.filter((g) => g._id !== goal._id), list[index - 1]) }))}>↑</button><button title="Move down" aria-label={`Move ${goal.outcome} down`} disabled={busy || index === list.length - 1} className="text-xs disabled:opacity-25 p-1" onClick={() => run(() => store.save({ id: goal._id, priority: list[index + 1].priority, order: goalOrderAt(list.filter((g) => g._id !== goal._id), list[index + 1], true) }))}>↓</button></div></div>
    </div>;
  }
  const nextSunday = shiftDate(today, (7 - goalDate(today).getDay()) % 7);
  return <div className="h-full overflow-y-auto p-4 md:p-6 space-y-6 text-fg">
    <header className="flex flex-wrap gap-3 items-center justify-between"><div><div className="flex items-center gap-2"><h1 className="text-2xl font-bold">Goals</h1><HelpPopover label="Planning workflow help" title="The planning cycle"><ol className="space-y-4">{CYCLE.map(([title, detail], i) => <li key={title} className="flex gap-3"><span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-primary-soft text-sm font-semibold text-primary">{i + 1}</span><div><h3 className="text-sm font-semibold">{title}</h3><p className="text-sm text-fg-muted mt-0.5">{detail}</p></div></li>)}</ol></HelpPopover></div></div><button className={primaryClass} disabled={store.loading || !!store.error} onClick={() => onEdit(newGoal(periodStart(year === new Date().getFullYear() ? today : `${year}-01-01`, cadence, weekStartsOn), cadence))}>+ Create goal</button></header>
    <section className="rounded-2xl bg-primary-soft/40 border border-primary/20 p-4"><div className="flex flex-wrap items-center justify-between gap-2 mb-3"><h2 className="font-semibold text-sm">Your next planning sessions</h2><span className="text-xs text-fg-muted">Every Sunday · Last day of each month · December 31</span></div><div className="grid sm:grid-cols-3 gap-3">{[["week", nextSunday], ["month", periodEnd(periodStart(today, "month"), "month")], ["year", `${today.slice(0, 4)}-12-31`]].map(([c, date]) => <div key={c}><p className="text-xs text-fg-subtle mb-1">{date}</p><ReviewTasks date={date} cadences={[c]} reviews={store.reviews} onOpen={onReview} onToggleDone={(data) => store.markReviewDone({ ...data, weekStartsOn })} /></div>)}</div>{store.reviews.length > 0 && <details className="mt-3 text-sm"><summary className="cursor-pointer text-fg-muted">Past reviews & drafts ({store.reviews.length})</summary><div className="mt-2 flex flex-wrap gap-2">{[...store.reviews].sort((a,b) => b.date.localeCompare(a.date)).map((r) => <button key={r._id} className={buttonClass} onClick={() => onReview(r)}>{r.completed ? "✓" : "Draft ·"} {cadenceName[r.cadence]} · {r.date}</button>)}</div></details>}</section>
    <div className="flex flex-wrap justify-between items-center gap-3"><div className="flex items-center gap-2"><button aria-label="Previous year" className={buttonClass} onClick={() => setYear(year - 1)}>←</button><span className="font-bold text-lg">{year}</span><button aria-label="Next year" className={buttonClass} onClick={() => setYear(year + 1)}>→</button></div><div className="flex gap-1 rounded-xl border border-edge p-1">{[["year", "Year"], ["month", "Months"], ["week", "Weeks"]].map(([value, name]) => <button key={value} aria-pressed={cadence === value} onClick={() => setCadence(value)} className={`px-3 py-1.5 rounded-lg text-sm ${cadence === value ? "bg-primary-soft text-primary font-semibold" : "text-fg-muted"}`}>{name}</button>)}</div><div className="flex gap-1">{["list", "timeline"].map((v) => <button key={v} aria-pressed={view === v} className={`${buttonClass} ${view === v ? "bg-primary-soft text-primary" : ""}`} onClick={() => setView(v)}>{v === "list" ? "List" : "Timeline"}</button>)}</div>{cadence === "week" && <select aria-label="Filter weeks by month" className={buttonClass} value={month} onChange={(e) => setMonth(e.target.value)}><option value="all">All months</option>{Array.from({ length: 12 }, (_, i) => <option key={i} value={i}>{new Date(year, i, 1).toLocaleDateString(undefined, { month: "long" })}</option>)}</select>}</div>
    {(error || store.error) && <div role="alert" className="text-sm text-red-500">{error || store.error} <button className="underline" onClick={store.refresh}>Retry</button></div>}
    {store.loading ? <p className="text-sm text-fg-muted">Loading goals…</p> : <>
      {view === "list" ? <div className="space-y-4">{periods.map((start) => {
        const list = filtered.filter((g) => goalInPeriod(g, start, cadence, weekStartsOn));
        const current = start === periodStart(today, cadence, weekStartsOn);
        return <section key={start} onDragOver={(e) => e.preventDefault()} onDrop={(e) => drop(e, start)} className={`rounded-2xl border p-4 ${current ? "border-primary/40 bg-primary-soft/10" : "border-edge bg-surface/40"}`}><div className="flex items-center justify-between gap-2 mb-3"><h2 className="font-semibold text-sm">{periodLabel(start, cadence)} {current && <span className="text-xs text-primary ml-2">Current</span>}</h2><div className="flex gap-2">{cadence === "week" && <button className="text-xs text-primary" onClick={() => onCalendar(start)}>Calendar ↗</button>}<button disabled={!!store.error} className="text-xs font-semibold text-primary" onClick={() => onEdit(newGoal(start, cadence))}>+ Goal</button></div></div><div className="space-y-2">{list.map((g, index) => row(g, start, index, list))}{!list.length && <p className="text-xs text-fg-subtle py-2">No goals yet. Add one or drop a goal here.</p>}</div></section>;
      })}</div> : <GoalTimeline goals={filtered} periods={periods} cadence={cadence} weekStartsOn={weekStartsOn} onEdit={onEdit} onOpen={onOpen} onDrop={drop} />}
    </>}
  </div>;
}

function GoalTimeline({ goals, periods, cadence, weekStartsOn, onEdit, onOpen, onDrop }) {
  const start = periods[0], end = nextPeriod(periods.at(-1), cadence);
  const total = goalDate(end) - goalDate(start);
  const position = (date) => Math.max(0, Math.min(100, (goalDate(date) - goalDate(start)) / total * 100));
  const today = dateKey(new Date());
  return <div className="overflow-x-auto border border-edge rounded-xl"><div className="min-w-[800px]">
    <div className="flex border-b border-edge bg-surface-hover"><div className="w-56 shrink-0 px-3 py-3 text-xs font-semibold">Goal / priority</div><div className="flex-1 flex">{periods.map((p, index) => <div key={p} className="flex-1 border-l border-edge text-center py-3 text-[10px] text-fg-muted" onDragOver={(e) => e.preventDefault()} onDrop={(e) => onDrop(e, p)} title={`Drop to move to ${periodLabel(p, cadence)}`}>{cadence === "week" ? goalDate(p).getDate() : cadence === "month" ? goalDate(p).toLocaleDateString(undefined, { month: "short" }) : `Year ${index + 1}`}</div>)}</div></div>
    {goals.map((goal) => <div key={goal._id} className="flex border-b last:border-b-0 border-edge"><div className="w-56 shrink-0 flex items-center gap-1 px-2"><button type="button" aria-label={`View ${goal.outcome}`} onClick={() => onOpen(goal)} className="min-w-0 flex-1 py-3 text-left text-xs font-medium truncate">{goal.priority} · {goal.outcome}</button><GoalActions goal={goal} onEdit={onEdit} /></div><div className="flex-1 relative h-14 flex">{periods.map((p) => <div key={p} className="flex-1 border-l border-edge hover:bg-primary-soft/50" onDragOver={(e) => e.preventDefault()} onDrop={(e) => onDrop(e, p)} />)}<button draggable onDragStart={(e) => e.dataTransfer.setData("application/x-pomo-goal", goal._id)} onClick={() => onOpen(goal)} title={`${goal.outcome} · Due ${goal.deadline}`} className={`absolute top-3 h-8 rounded-md text-xs px-2 truncate text-left ${goal.completed ? "bg-success-soft text-success" : "bg-primary-soft text-primary border border-primary/20"}`} style={{ left: `${position(periodStart(goal.periodStart, cadence, weekStartsOn))}%`, width: `${Math.max(0.7, position(shiftDate(goal.deadline, 1)) - position(periodStart(goal.periodStart, cadence, weekStartsOn)))}%` }}>{goal.completed ? "✓ " : ""}{goal.outcome}</button>{today >= start && today < end && <span title="Today" className="absolute inset-y-0 border-l-2 border-primary pointer-events-none" style={{ left: `${position(today)}%` }} />}</div></div>)}
    {!goals.length && <p className="p-8 text-sm text-fg-muted text-center">Create a goal to see its timeline.</p>}
    <p className="p-3 text-xs text-fg-subtle">Drag a bar onto a period above to move the goal. Bars run from the period start to the deadline.</p>
  </div></div>;
}
