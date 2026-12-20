"use client";

// The Goals column beside the planner calendar: the goals of the week on
// screen, its month and its year, each tickable and opening its overview.

import React, { useState } from "react";
import { compareGoals, goalInPeriod, goalProgress, periodLabel, periodStart } from "@/lib/goals.mjs";
import { AreaChip, GoalProgress, areaOfGoal } from "./GoalLinks";

const PRIORITY_DOT = { 1: "bg-red-500", 2: "bg-amber-500", 3: "bg-sky-500" };
const PRIORITY_NAME = { 1: "High", 2: "Medium", 3: "Low" };

export default function GoalsPanel({ goals = [], projects = [], milestones = [], weekStart, weekStartsOn, loading, onOpen, onToggle, onAdd, onClose }) {
  const [busy, setBusy] = useState(null);
  const groups = [["week", "This week"], ["month", "This month"], ["year", "This year"]].map(([cadence, name]) => {
    const start = periodStart(weekStart, cadence, weekStartsOn);
    return { cadence, name, start, label: periodLabel(start, cadence), list: goals.filter((g) => g.cadence === cadence && goalInPeriod(g, start, cadence, weekStartsOn)).sort(compareGoals) };
  });
  const open = groups.reduce((n, g) => n + g.list.filter((x) => !x.completed).length, 0);

  const toggle = async (goal) => {
    if (busy) return;
    setBusy(goal._id);
    try { await onToggle(goal); } finally { setBusy(null); }
  };

  return (
    <aside className="h-full flex flex-col min-h-0 bg-surface border border-edge rounded-2xl shadow-sm overflow-hidden" aria-label="Goals">
      <header className="flex items-center justify-between gap-2 px-3 pt-3 pb-2.5 border-b border-edge">
        <div className="min-w-0">
          <h3 className="text-sm font-semibold text-fg leading-tight">Goals</h3>
          <p className="text-[11px] text-fg-subtle">{open} open</p>
        </div>
        <button type="button" onClick={onClose} className="p-1 rounded-md text-fg-subtle hover:text-fg hover:bg-surface-hover transition-colors" aria-label="Hide the goals column">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" className="w-4 h-4" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18" /></svg>
        </button>
      </header>
      <div className="flex-1 min-h-0 overflow-y-auto p-2 divide-y divide-edge [scrollbar-width:thin]">
        {loading ? <p className="px-3 py-6 text-center text-xs text-fg-subtle">Loading goals…</p> : groups.map((g) => (
          <section key={g.cadence} className="py-2 first:pt-0">
            <div className="flex items-center gap-2 px-1.5 py-1">
              <h4 className="flex-1 min-w-0 truncate text-xs font-semibold text-fg-muted">{g.name} <span className="font-normal text-fg-subtle">· {g.label}</span></h4>
              <button type="button" disabled={loading} onClick={() => onAdd(g.start, g.cadence)} className="text-xs font-semibold text-primary px-1.5 rounded-md hover:bg-primary-soft">+ Goal</button>
            </div>
            {g.list.map((goal) => {
              const progress = goalProgress(goal, milestones);
              const meta = !progress.manual || areaOfGoal(goal, projects);
              return (
                <div key={goal._id} className="group flex items-start gap-2 px-1.5 py-1.5 rounded-lg hover:bg-surface-hover">
                  <input type="checkbox" className="accent-primary shrink-0 mt-1" checked={!!goal.completed} disabled={busy === goal._id} onChange={() => toggle(goal)} aria-label={`Mark “${goal.outcome}” ${goal.completed ? "not achieved" : "achieved"}`} />
                  <button type="button" onClick={() => onOpen(goal)} className="flex-1 min-w-0 text-left">
                    <span className={`block text-sm truncate ${goal.completed ? "line-through text-fg-subtle" : "text-fg"}`}>{goal.outcome}</span>
                    {meta ? (
                      <span className="flex flex-wrap items-center gap-x-2 gap-y-0.5 mt-0.5">
                        <AreaChip goal={goal} projects={projects} />
                        <GoalProgress progress={progress} />
                      </span>
                    ) : null}
                  </button>
                  <span className={`w-2 h-2 rounded-full shrink-0 mt-1.5 ${PRIORITY_DOT[goal.priority] || PRIORITY_DOT[2]}`} aria-label={`${PRIORITY_NAME[goal.priority] || "Medium"} priority`} />
                </div>
              );
            })}
            {!g.list.length ? <p className="px-2 py-1 text-xs text-fg-subtle">No goals yet.</p> : null}
          </section>
        ))}
      </div>
    </aside>
  );
}
