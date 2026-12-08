"use client";
import React, { useState } from "react";
import ModalShell from "@/components/planner/ModalShell";
import CalendarPicker from "@/components/ui/CalendarPicker";
import HelpPopover from "@/components/ui/HelpPopover";
import { apiJson } from "@/lib/plannerApi";
import { CYCLE, compareGoals, goalInPeriod, periodStart, periodEnd, periodLabel, reviewPeriods, shiftDate } from "@/lib/goals.mjs";
import { buttonClass, cadenceName, inputClass, primaryClass } from "./GoalsPage";

const keyOf = (item) => `${item.kind}:${item.id}`;
const taskDate = (task) => task.scheduledDate?.slice(0, 10) || "";

export default function PlanningReviewDialog({ review, store, tasks, weekPlans, projects, weekStartsOn, onClose, onRefresh, onCalendar }) {
  const saved = store.reviews.find((r) => r.date === review.date && r.cadence === review.cadence);
  const { current, next } = reviewPeriods(review.date, review.cadence, weekStartsOn);
  const currentEnd = periodEnd(current, review.cadence), end = periodEnd(next, review.cadence);
  const [step, setStep] = useState(0);
  const [reflection, setReflection] = useState(saved?.reflection || "");
  const [items, setItems] = useState((saved?.items || []).map((i) => ({ ...i, date: i.date < next ? next : i.date > end ? end : i.date })));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [dirty, setDirty] = useState(false);
  const [search, setSearch] = useState("");
  const [capture, setCapture] = useState("");
  const [projectId, setProjectId] = useState(projects[0]?._id || "");
  const [captured, setCaptured] = useState([]);
  const allTasks = [...tasks, ...captured.filter((t) => !tasks.some((existing) => existing._id === t._id))];
  const weekTasks = weekPlans.flatMap((p) => (p.days || []).flatMap((d) => (d.tasks || []).map((t) => ({ kind: "weekTask", id: String(t._id), planId: String(p._id), title: t.taskName, completed: t.completed, date: shiftDate(p.weekStart, d.dayOfWeek), startMinute: t.startMinute ?? null }))));
  const goalCandidates = store.goals.filter((g) => g.cadence === review.cadence).sort(compareGoals).map((g) => ({ kind: "goal", id: g._id, title: g.outcome, completed: g.completed, date: g.deadline, period: g.periodStart, startMinute: null }));
  const taskCandidates = allTasks.map((t) => ({ kind: "task", id: t._id, title: t.title, completed: t.completed, date: taskDate(t), startMinute: t.startMinute ?? null }));
  const all = [...goalCandidates, ...taskCandidates, ...weekTasks];
  const candidates = all.filter((i) => !i.completed && (items.some((s) => keyOf(s) === keyOf(i)) || (i.kind === "goal" ? periodStart(i.period, review.cadence, weekStartsOn) <= next : !i.date || i.date <= end)));
  const previousGoals = store.goals.filter((g) => goalInPeriod(g, current, review.cadence, weekStartsOn));
  const previousTasks = [...taskCandidates, ...weekTasks].filter((t) => t.date >= current && t.date <= currentEnd);
  const upcoming = candidates.filter((i) => i.kind === "goal" ? periodStart(i.period, review.cadence, weekStartsOn) === next : i.date >= next && i.date <= end);
  const chosen = items.map((item) => ({ ...item, title: all.find((i) => keyOf(i) === keyOf(item))?.title || "Unavailable item — remove before saving" }));
  const changeItems = (nextItems) => { setItems(nextItems); setDirty(true); };
  const close = () => { if (!dirty || window.confirm("Close without saving your latest review changes? Use Save draft to keep them.")) onClose(); };
  function toggle(candidate) {
    const key = keyOf(candidate);
    if (items.some((i) => keyOf(i) === key)) changeItems(items.filter((i) => keyOf(i) !== key));
    else changeItems([...items, { kind: candidate.kind, id: candidate.id, ...(candidate.planId ? { planId: candidate.planId } : {}), date: candidate.date >= next && candidate.date <= end ? candidate.date : candidate.kind === "goal" ? end : next, startMinute: candidate.startMinute }]);
  }
  function move(from, to) {
    if (from < 0 || to < 0 || to >= items.length || from === to) return;
    const list = [...items]; list.splice(to, 0, list.splice(from, 1)[0]); changeItems(list);
  }
  async function save(completed) {
    setBusy(true); setError("");
    try {
      await store.saveReview({ cadence: review.cadence, date: review.date, weekStartsOn, reflection, items, completed });
      setDirty(false);
      if (completed) { await onRefresh(); onClose(); }
    } catch (e) { setError(e.message); } finally { setBusy(false); }
  }
  async function addCapture(e) {
    e.preventDefault(); if (!capture.trim() || !projectId) return;
    setBusy(true); setError("");
    try {
      const task = await apiJson("/api/tasks", { method: "POST", body: JSON.stringify({ title: capture.trim(), projectId }) });
      setCaptured((prev) => [...prev, task]); setCapture("");
      changeItems([...items, { kind: "task", id: task._id, date: next, startMinute: null }]);
      await onRefresh();
    } catch (e) { setError(e.message); } finally { setBusy(false); }
  }
  const help = [
    ["Look back at the period that just ended: what got done, what didn't, and why.", "Write what went well, what got in the way, what you learned and what you'll change."],
    [`Choose the goals and tasks for ${periodLabel(next, review.cadence)}. Unfinished work is listed so you can carry it forward.`, "A captured task is saved to Tasks right away; its date is applied when you finish."],
    ["Put what matters most at the top. Drag to rank, or use the arrows.", "Selected goals become high priority in this order."],
    [`Give each goal a deadline and each task a day and, if you like, a time. Dates stay within the next ${review.cadence}.`],
    ["Your plan, in order. Start with the top priority and follow the time you set.", "Finishing updates the original goals and tasks. Unselected items keep their dates."],
    [`During the ${review.cadence}, move tasks on the calendar when plans change and mark goals done as you meet them.`, "Finishing saves your reflection and plan here, and schedules what you picked. Your next planning session will be waiting on the calendar."],
  ][step];
  const selectionList = (list) => <div className="space-y-1">{list.filter((i) => i.title.toLowerCase().includes(search.toLowerCase())).map((i) => <label key={keyOf(i)} className="flex items-start gap-3 p-3 border border-edge rounded-xl hover:bg-surface-hover cursor-pointer"><input type="checkbox" checked={items.some((s) => keyOf(s) === keyOf(i))} onChange={() => toggle(i)} className="mt-1 accent-primary" /><span className="flex-1 text-sm break-words">{i.title}<span className="block text-xs text-fg-subtle mt-1">{i.kind === "goal" ? "Goal" : i.kind === "weekTask" ? "Calendar task" : "Task"} · {i.date || "Unscheduled"}{i.date && i.date < next ? " · Carry forward" : ""}</span></span></label>)}</div>;
  return <ModalShell open title={`${cadenceName[review.cadence]} planning`} subtitle={`${periodLabel(current, review.cadence)} → ${periodLabel(next, review.cadence)}`} size="xl" onClose={busy ? undefined : close} closeOnBackdrop={false} headerRight={<HelpPopover label={`${CYCLE[step][0]} help`} title={`${step + 1}. ${CYCLE[step][0]}`}><div className="space-y-2 text-sm text-fg-muted">{help.map((line) => <p key={line}>{line}</p>)}</div></HelpPopover>} footer={<><button disabled={busy} className={`${buttonClass} mr-auto`} onClick={() => save(false)}>{busy ? "Saving…" : "Save draft"}</button><button disabled={busy || step === 0} className={buttonClass} onClick={() => setStep(step - 1)}>Back</button>{step < 5 ? <button disabled={busy} className={primaryClass} onClick={() => setStep(step + 1)}>Continue</button> : <button disabled={busy} className={primaryClass} onClick={() => save(true)}>{busy ? "Saving…" : "Finish & schedule plan"}</button>}</>}>
    <div className="p-5 space-y-5">
      <nav aria-label="Planning cycle" className="grid grid-cols-3 sm:grid-cols-6 gap-1">{CYCLE.map(([title], i) => <button key={title} aria-current={step === i ? "step" : undefined} disabled={busy} className={`rounded-lg px-2 py-2 text-xs ${step === i ? "bg-primary-soft text-primary font-bold" : "bg-surface-hover text-fg-muted"}`} onClick={() => setStep(i)}>{i + 1}. {title}</button>)}</nav>
      {error && <p role="alert" className="text-sm text-red-500">{error}</p>}
      {step === 0 && <><div className="grid grid-cols-2 gap-3">{[["Goals completed", previousGoals], ["Tasks completed", previousTasks]].map(([label, list]) => <div key={label} className="border border-edge rounded-xl p-4"><p className="text-2xl font-bold">{list.filter((i) => i.completed).length}<span className="text-fg-subtle text-sm"> / {list.length}</span></p><p className="text-xs text-fg-muted">{label}</p></div>)}</div><details className="text-sm"><summary className="cursor-pointer text-fg-muted">Review this period’s goals and tasks</summary><ul className="mt-2 space-y-1">{[...previousGoals.map((g) => ({ id: g._id, title: g.outcome, completed: g.completed })), ...previousTasks].map((i) => <li key={i.id} className="border-b border-edge py-2">{i.completed ? "✓" : "○"} {i.title}</li>)}</ul>{!previousGoals.length && !previousTasks.length && <p className="text-fg-subtle mt-2">No goals or dated tasks in this period yet.</p>}</details><label className="block text-sm font-medium">Reflection<textarea rows={7} maxLength={12000} className={`${inputClass} mt-2`} value={reflection} onChange={(e) => { setReflection(e.target.value); setDirty(true); }} placeholder="What went well? What got in the way? What did I learn, and what will I change?" /></label></>}
      {step === 1 && <><form onSubmit={addCapture} className="rounded-xl bg-surface-hover p-3 space-y-2"><label className="block text-sm font-medium">Capture a task<input className={`${inputClass} mt-1`} maxLength={200} value={capture} onChange={(e) => setCapture(e.target.value)} placeholder="A task or commitment to remember…" /></label><div className="flex flex-wrap gap-2"><select aria-label="Project for captured task" className={`${inputClass} flex-1 min-w-32`} value={projectId} onChange={(e) => setProjectId(e.target.value)}><option value="">Choose a project</option>{projects.map((p) => <option key={p._id} value={p._id}>{p.name}</option>)}</select><button disabled={busy || !capture.trim() || !projectId} className={buttonClass}>Add task</button></div>{projects.length === 0 && <p className="text-xs text-fg-subtle">Create a project in Tasks first.</p>}</form><input aria-label="Search goals and tasks" className={inputClass} placeholder="Find goals and tasks…" value={search} onChange={(e) => setSearch(e.target.value)} /><h3 className="font-semibold text-sm">Next period · {upcoming.length}</h3>{selectionList(upcoming)}{!upcoming.length && <p className="text-sm text-fg-subtle">Nothing planned yet.</p>}<h3 className="font-semibold text-sm">Open goals & tasks · {candidates.length - upcoming.length}</h3>{selectionList(candidates.filter((i) => !upcoming.includes(i)))}<p className="text-sm text-primary">{items.length} selected</p></>}
      {step === 2 && <><div className="space-y-2">{chosen.map((item, index) => <div key={keyOf(item)} draggable onDragStart={(e) => e.dataTransfer.setData("application/x-planning-item", keyOf(item))} onDragOver={(e) => e.preventDefault()} onDrop={(e) => { e.preventDefault(); move(items.findIndex((i) => keyOf(i) === e.dataTransfer.getData("application/x-planning-item")), index); }} className="flex gap-3 items-center p-3 border border-edge rounded-xl"><span className="text-primary font-semibold cursor-grab">{index + 1}</span><span className="flex-1 text-sm break-words">{item.title}</span><button aria-label={`Move ${item.title} up`} className={buttonClass} disabled={index === 0} onClick={() => move(index, index - 1)}>↑</button><button aria-label={`Move ${item.title} down`} className={buttonClass} disabled={index === chosen.length - 1} onClick={() => move(index, index + 1)}>↓</button><button aria-label={`Remove ${item.title}`} className={buttonClass} onClick={() => changeItems(items.filter((i) => keyOf(i) !== keyOf(item)))}>×</button></div>)}</div>{!chosen.length && <p className="text-sm text-fg-subtle">Nothing selected yet.</p>}</>}
      {step === 3 && <><div className="space-y-3">{chosen.map((item, index) => <div key={keyOf(item)} className="border border-edge rounded-xl p-3"><p className="text-sm font-medium mb-2">{index + 1}. {item.title}</p><div className="flex flex-wrap gap-3"><div className="text-xs text-fg-muted"><span>{item.kind === "goal" ? "Deadline" : "Day"}</span><CalendarPicker label={item.kind === "goal" ? "Deadline" : "Day"} min={next} max={end} weekStartsOn={weekStartsOn} value={item.date} className="mt-1" disabled={busy} onChange={(date) => changeItems(items.map((i, at) => at === index ? { ...i, date } : i))} /></div>{item.kind !== "goal" && <label className="text-xs text-fg-muted">Time (optional)<input type="time" value={item.startMinute == null ? "" : `${String(Math.floor(item.startMinute / 60)).padStart(2, "0")}:${String(item.startMinute % 60).padStart(2, "0")}`} className={`${inputClass} mt-1`} onChange={(e) => changeItems(items.map((i, at) => at === index ? { ...i, startMinute: e.target.value ? Number(e.target.value.slice(0, 2)) * 60 + Number(e.target.value.slice(3)) : null } : i))} /></label>}</div></div>)}</div>{!chosen.length && <p className="text-sm text-fg-subtle">No items selected to schedule.</p>}</>}
      {step === 4 && <><ol className="space-y-2">{chosen.map((i, index) => <li key={keyOf(i)} className="rounded-xl border border-edge p-3 text-sm"><span className="font-semibold">{index + 1}. {i.title}</span><span className="block text-xs text-fg-muted mt-1">{i.date}{i.startMinute != null ? ` · ${String(Math.floor(i.startMinute / 60)).padStart(2, "0")}:${String(i.startMinute % 60).padStart(2, "0")}` : ""}</span></li>)}</ol></>}
      {step === 5 && <><p className="text-sm">{items.length} priorities · {periodLabel(next, review.cadence)}</p>{saved?.completed && <button className={buttonClass} onClick={() => { if (!dirty || window.confirm("Leave unsaved changes and open the calendar?")) { onClose(); onCalendar(next); } }}>Open calendar ↗</button>}</>}
    </div>
  </ModalShell>;
}
