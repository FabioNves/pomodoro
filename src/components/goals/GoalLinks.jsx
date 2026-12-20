"use client";

// Goals ↔ areas and projects, as the goals screens show them: the area a
// goal is an objective of (Goal.area, none = personal), the picker for it,
// and the progress derived from the projects serving it (goalProgress() in
// src/lib/goals.mjs; never stored).

import React from "react";
import Dropdown from "@/components/ui/Dropdown";
import { getProjectColorMeta } from "@/lib/projectColors";

const idOf = (v) => (v == null ? null : String(v?._id ?? v));

/** The area (Planner project) a goal belongs to, or null for a personal goal. */
export const areaOfGoal = (goal, projects = []) =>
  goal?.area ? projects.find((p) => idOf(p._id) === idOf(goal.area)) || null : null;

/** A small chip naming the goal's area; nothing for a personal goal. */
export function AreaChip({ goal, projects = [], className = "" }) {
  const area = areaOfGoal(goal, projects);
  if (!area) return null;
  const color = getProjectColorMeta(area.headerColor);
  return (
    <span className={`inline-flex items-center gap-1 max-w-full min-w-0 rounded-full border border-edge bg-surface-2 px-2 py-0.5 text-[11px] font-medium text-fg-muted ${className}`}>
      <span className={`w-2 h-2 rounded-full shrink-0 ${color.swatchClass}`} aria-hidden="true" />
      <span className="truncate">{area.name}</span>
    </span>
  );
}

/** "2/3 projects" with a thin bar, for a goal projects serve. */
export function GoalProgress({ progress, className = "" }) {
  if (!progress || progress.manual) return null;
  return (
    <span className={`inline-flex items-center gap-1.5 min-w-0 text-[11px] text-fg-muted ${className}`}>
      <span className="block w-14 h-1 rounded-full bg-edge overflow-hidden shrink-0" aria-hidden="true">
        <span className="block h-full rounded-full bg-success" style={{ width: `${progress.percent}%` }} />
      </span>
      <span className="tabular-nums whitespace-nowrap">{progress.done}/{progress.total} projects</span>
    </span>
  );
}

/** Pick the goal's area: "Personal (no area)" or one of the user's areas. */
export function AreaPicker({ value, onChange, projects = [], disabled = false }) {
  const current = idOf(value);
  const known = projects.some((p) => idOf(p._id) === current);
  const options = [
    { value: "", label: "Personal (no area)", colorClass: "border border-edge-strong" },
    ...(current && !known ? [{ value: current, label: "Other area", colorClass: "bg-edge-strong" }] : []),
    ...projects.map((p) => ({ value: idOf(p._id), label: p.name, colorClass: getProjectColorMeta(p.headerColor).swatchClass })),
  ];
  return (
    <Dropdown
      value={current || ""}
      onChange={(v) => onChange(v || null)}
      options={options}
      block
      disabled={disabled}
      menuLabel="Area"
      className="mt-1"
      triggerClassName="rounded-xl! bg-surface! px-3! py-2! hover:border-edge-strong"
    />
  );
}
