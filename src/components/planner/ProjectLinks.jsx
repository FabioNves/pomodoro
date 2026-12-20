"use client";

// A project's two links: the business function that owns it and the goal it
// serves (ProjectMilestone.businessFunction / servesGoal). Shared by the
// area page and the area "⋮" modal. Functions come from the area's Studio
// organization; goals from the area's own goals (src/lib/goals.mjs).

import React from "react";
import Dropdown from "@/components/ui/Dropdown";
import { FUNCTIONS, functionName, functionsOf } from "@/lib/business/functions";
import { goalsOfArea } from "@/lib/goals.mjs";

/** The Studio org an area is connected to, or null. */
export function orgOfArea(project, studio) {
  if (!studio?.connected || !project?.studioOrg) return null;
  return studio.orgs.find((o) => o.id === project.studioOrg) || null;
}

/** The functions an area can file projects under: its org's, core first. */
export function areaFunctions(project, studio) {
  const org = orgOfArea(project, studio);
  return org ? functionsOf(org.profile?.functions) : [];
}

const idOf = (v) => (v == null ? null : String(v?._id ?? v));

export function IconTarget({ className = "w-3.5 h-3.5" }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" className={className} aria-hidden="true">
      <circle cx="12" cy="12" r="8.5" />
      <circle cx="12" cy="12" r="4.5" />
      <circle cx="12" cy="12" r="0.8" fill="currentColor" />
    </svg>
  );
}

export function IconFunction({ className = "w-3.5 h-3.5" }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden="true">
      <rect x="3.5" y="3.5" width="7" height="7" rx="1.5" />
      <rect x="13.5" y="3.5" width="7" height="7" rx="1.5" />
      <rect x="3.5" y="13.5" width="7" height="7" rx="1.5" />
      <rect x="13.5" y="13.5" width="7" height="7" rx="1.5" />
    </svg>
  );
}

const chipClass = "inline-flex items-center gap-1 max-w-full rounded-full border px-2 py-0.5 text-[11px] font-medium";

/** The function a project belongs to, as a small chip (nothing when none). */
export function FunctionChip({ id, core = false }) {
  const name = functionName(id);
  if (!name) return null;
  return (
    <span className={`${chipClass} ${core ? "border-primary/30 bg-primary-soft text-primary" : "border-edge bg-surface-2 text-fg-muted"}`}>
      <IconFunction className="w-3 h-3 shrink-0" />
      <span className="truncate">{name}</span>
    </span>
  );
}

/** The goal a project serves, as a small chip (nothing when none). */
export function GoalChip({ goal, onClick }) {
  if (!goal) return null;
  const Tag = onClick ? "button" : "span";
  return (
    <Tag
      {...(onClick ? { type: "button", onClick } : {})}
      className={`${chipClass} border-success/30 bg-success-soft text-success ${onClick ? "hover:brightness-95" : ""}`}
    >
      <IconTarget className="w-3 h-3 shrink-0" />
      <span className="truncate">{goal.outcome}</span>
    </Tag>
  );
}

const triggerClass = "rounded-lg! bg-surface-2! px-2! py-1.5! hover:border-edge-strong";

/**
 * Pick the function that owns a project. Offers the area's org functions;
 * a value outside them (the org dropped it) is kept and shown.
 */
export function FunctionSelect({ value, onChange, functions = [], className = "" }) {
  const known = new Set(functions.map((f) => f.id));
  const extra = value && !known.has(value) ? FUNCTIONS.filter((f) => f.id === value) : [];
  const toOption = (f) => ({ value: f.id, label: f.name, colorClass: f.core ? "bg-primary" : "bg-edge-strong" });
  // One flat list, core functions first (their dot is the accent colour).
  const all = [...functions, ...extra];
  const options = [
    { value: "", label: "No function", colorClass: "border border-edge-strong" },
    ...all.filter((f) => f.core).map(toOption),
    ...all.filter((f) => !f.core).map(toOption),
  ];
  return (
    <Dropdown
      value={value || ""}
      onChange={(v) => onChange(v || null)}
      options={options}
      block
      menuLabel="Function"
      className={className}
      triggerClassName={triggerClass}
    />
  );
}

/** Pick the goal a project serves, among the area's goals. */
export function GoalSelect({ value, onChange, goals = [], areaId, className = "" }) {
  const own = goalsOfArea(goals, areaId).filter((g) => !g.completed || idOf(g._id) === idOf(value));
  const current = goals.find((g) => idOf(g._id) === idOf(value));
  const list = current && !own.includes(current) ? [current, ...own] : own;
  const options = [
    { value: "", label: "No goal", colorClass: "border border-edge-strong" },
    ...list.map((g) => ({ value: idOf(g._id), label: g.outcome, colorClass: "bg-success" })),
  ];
  return (
    <Dropdown
      value={idOf(value) || ""}
      onChange={(v) => onChange(v || null)}
      options={options}
      block
      menuLabel="Goal"
      emptyText="This area has no goals yet"
      className={className}
      triggerClassName={triggerClass}
    />
  );
}
