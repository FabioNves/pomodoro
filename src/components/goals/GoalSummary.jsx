"use client";

import React from "react";
import ModalShell from "@/components/planner/ModalShell";
import GoalActions from "./GoalActions";
import { goalItems, goalDate, periodLabel, periodStart } from "@/lib/goals.mjs";

const PRIORITY = {
  1: { label: "High", className: "border-red-500/40 text-red-500" },
  2: { label: "Medium", className: "border-amber-500/40 text-amber-500" },
  3: { label: "Low", className: "border-sky-500/40 text-sky-500" },
};

export default function GoalSummary({ goal, weekStartsOn, onEdit, onClose }) {
  const reasons = goalItems(goal.purpose), actions = goalItems(goal.action);
  const due = goalDate(goal.deadline).toLocaleDateString(undefined, { day: "numeric", month: "long", year: "numeric" });
  const priority = PRIORITY[goal.priority] || PRIORITY[2];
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
      </dl>
      <section aria-label="Why" className="py-5"><h3 className="text-sm font-semibold mb-3">Why</h3>{reasons.length ? <ul className="space-y-2.5">{reasons.map((item, index) => <li key={index} className="flex gap-3 text-sm leading-relaxed"><span className="mt-2 h-1.5 w-1.5 shrink-0 rounded-full bg-primary" aria-hidden="true" /><span className="break-words min-w-0">{item}</span></li>)}</ul> : <p className="text-sm text-fg-subtle">No reasons added yet.</p>}</section>
      <section aria-label="Success criteria" className="py-5"><h3 className="text-sm font-semibold mb-2">Success criteria</h3><p className="text-sm leading-relaxed whitespace-pre-wrap break-words text-fg-muted">{goal.metric || "No success criteria added yet."}</p></section>
      <section aria-label="Recurring actions" className="py-5"><h3 className="text-sm font-semibold mb-3">Recurring actions</h3>{actions.length ? <ol className="space-y-3">{actions.map((item, index) => <li key={index} className="flex gap-3 items-start text-sm leading-relaxed"><span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-primary-soft text-primary text-xs font-semibold">{index + 1}</span><span className="min-w-0 break-words">{item}</span></li>)}</ol> : <p className="text-sm text-fg-subtle">No recurring actions added yet.</p>}</section>
    </article>
  </ModalShell>;
}
