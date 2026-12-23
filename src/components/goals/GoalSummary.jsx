"use client";

import React from "react";
import ModalShell from "@/components/planner/ModalShell";
import GoalActions from "./GoalActions";
import { MEASURE_SOURCES, goalItems, goalDate, goalProgress, periodLabel, periodStart, projectsServing } from "@/lib/goals.mjs";
import { MILESTONE_STATUSES } from "@/lib/milestones";
import { AreaChip, GoalProgress, areaOfGoal } from "./GoalLinks";

const PRIORITY = {
  1: { label: "High", className: "border-red-500/40 text-red-500" },
  2: { label: "Medium", className: "border-amber-500/40 text-amber-500" },
  3: { label: "Low", className: "border-sky-500/40 text-sky-500" },
};

export default function GoalSummary({ goal, weekStartsOn, projects = [], milestones = [], onEdit, onClose }) {
  const reasons = goalItems(goal.purpose), actions = goalItems(goal.action);
  const due = goalDate(goal.deadline).toLocaleDateString(undefined, { day: "numeric", month: "long", year: "numeric" });
  const priority = PRIORITY[goal.priority] || PRIORITY[2];
  const progress = goalProgress(goal, milestones);
  const serving = projectsServing(goal, milestones);
  const areaName = (id) => projects.find((p) => String(p._id) === String(id?._id ?? id))?.name || "";
  const statusLabel = (key) => MILESTONE_STATUSES.find((s) => s.key === key)?.label || key;
  const status = goal.completed
    ? { label: "✓ Achieved", className: "border-success/40 bg-success-soft text-success" }
    : { label: "In progress", className: "border-primary/40 bg-primary-soft text-primary" };
  const header = <div className="flex flex-wrap items-center justify-end gap-2 text-xs">
    <span className={`rounded-full border px-2.5 py-0.5 font-semibold ${status.className}`}>{status.label}</span>
    <span className="text-fg-muted">{periodLabel(periodStart(goal.periodStart, goal.cadence, weekStartsOn), goal.cadence)}</span>
    <GoalActions goal={goal} onEdit={onEdit} />
  </div>;
  return <ModalShell open title="Goal overview" size="lg" onClose={onClose} headerRight={header}>
    <article className="px-5 sm:px-6 text-fg divide-y divide-edge">
      <h2 className="py-5 text-xl sm:text-2xl font-semibold leading-snug break-words">{goal.outcome}</h2>
      <dl className="grid grid-cols-2 gap-3 py-5">
        <div><dt className="text-xs text-fg-subtle">Deadline</dt><dd className="mt-1 text-sm font-medium">{due}</dd></div>
        <div><dt className="text-xs text-fg-subtle">Priority</dt><dd className="mt-1"><span className={`inline-flex rounded-full border px-2.5 py-0.5 text-xs font-semibold ${priority.className}`}>{priority.label}</span></dd></div>
        <div><dt className="text-xs text-fg-subtle">Area</dt><dd className="mt-1 text-sm">{areaOfGoal(goal, projects) ? <AreaChip goal={goal} projects={projects} /> : <span className="text-fg-muted">Personal</span>}</dd></div>
        {!progress.manual && <div><dt className="text-xs text-fg-subtle">Progress</dt><dd className="mt-1.5"><GoalProgress progress={progress} />{progress.measure && <span className="mt-1 block text-[11px] text-fg-subtle">{MEASURE_SOURCES.find((m) => m.key === goal.measure.source)?.label}{goal.measure.source === "timer" ? (goal.measure.scope === "all" ? " · all focus hours" : " · this area") : ""}{progress.total ? ` · ${progress.done}/${progress.total} projects` : ""}</span>}{progress.measure?.error && <span role="alert" className="mt-1 block text-[11px] text-amber-500">{progress.measure.error}</span>}</dd></div>}
      </dl>
      {serving.length > 0 && <section aria-label="Projects serving this goal" className="py-5"><h3 className="text-sm font-semibold mb-3">Projects serving it</h3><ul className="space-y-1.5">{serving.map((p) => <li key={p._id} className="flex items-center gap-2 text-sm"><span className={`h-2 w-2 shrink-0 rounded-full ${p.status === "completed" ? "bg-success" : "bg-edge-strong"}`} aria-hidden="true" /><span className={`min-w-0 flex-1 truncate ${p.status === "completed" ? "text-fg-subtle line-through" : ""}`}>{p.name}</span><span className="shrink-0 text-xs text-fg-subtle">{[areaName(p.project), statusLabel(p.status)].filter(Boolean).join(" · ")}</span></li>)}</ul></section>}
      <section aria-label="Why" className="py-5"><h3 className="text-sm font-semibold mb-3">Why</h3>{reasons.length ? <ul className="space-y-2.5">{reasons.map((item, index) => <li key={index} className="flex gap-3 text-sm leading-relaxed"><span className="mt-2 h-1.5 w-1.5 shrink-0 rounded-full bg-primary" aria-hidden="true" /><span className="break-words min-w-0">{item}</span></li>)}</ul> : <p className="text-sm text-fg-subtle">No reasons added yet.</p>}</section>
      <section aria-label="Success criteria" className="py-5"><h3 className="text-sm font-semibold mb-2">Success criteria</h3><p className="text-sm leading-relaxed whitespace-pre-wrap break-words text-fg-muted">{goal.metric || "No success criteria added yet."}</p></section>
      <section aria-label="Recurring actions" className="py-5"><h3 className="text-sm font-semibold mb-3">Recurring actions</h3>{actions.length ? <ol className="space-y-3">{actions.map((item, index) => <li key={index} className="flex gap-3 items-start text-sm leading-relaxed"><span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-primary-soft text-primary text-xs font-semibold">{index + 1}</span><span className="min-w-0 break-words">{item}</span></li>)}</ol> : <p className="text-sm text-fg-subtle">No recurring actions added yet.</p>}</section>
    </article>
  </ModalShell>;
}
