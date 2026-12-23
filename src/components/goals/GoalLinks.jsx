"use client";

// Goals ↔ areas and projects, as the goals screens show them: the area a
// goal is an objective of (Goal.area, none = personal), the picker for it,
// and the progress derived from the projects serving it (goalProgress() in
// src/lib/goals.mjs; never stored).

import React, { useEffect, useState } from "react";
import Dropdown from "@/components/ui/Dropdown";
import { HelpTip } from "@/components/business/IdeaTasks";
import { apiJson } from "@/lib/plannerApi";
import { getProjectColorMeta } from "@/lib/projectColors";
import { IconArea } from "@/components/areas/AreaIcons";
import { MEASURE_SOURCES, progressText } from "@/lib/goals.mjs";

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
      <IconArea className={`w-3 h-3 shrink-0 ${color.textClass}`} />
      <span className="truncate">{area.name}</span>
    </span>
  );
}

/** "2/3 projects" (or "320 / 500 paying users" for a goal with a number) with a thin bar. */
export function GoalProgress({ progress, className = "" }) {
  if (!progress || progress.manual) return null;
  const error = progress.measure?.error;
  return (
    <span className={`inline-flex items-center gap-1.5 min-w-0 text-[11px] text-fg-muted ${className}`}>
      <span className="block w-14 h-1 rounded-full bg-edge overflow-hidden shrink-0" aria-hidden="true">
        <span className="block h-full rounded-full bg-success" style={{ width: `${progress.percent}%` }} />
      </span>
      <span className="tabular-nums whitespace-nowrap">{progressText(progress)}</span>
      {error ? <span className="text-amber-500" role="img" aria-label={`Not read: ${error}`}>!</span> : null}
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
    ...projects.map((p) => ({ value: idOf(p._id), label: p.name, colorClass: getProjectColorMeta(p.headerColor).swatchClass, icon: IconArea })),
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

const fieldClass = "w-full rounded-xl border border-edge bg-surface px-3 py-2 text-sm text-fg focus:outline-none focus:ring-2 focus:ring-primary/40";
export const emptyMeasure = { source: "typed", label: "", target: "", value: "", figure: "", scope: "area" };

/** The Studio numbers an area's organization can give (asked once per area while the editor is open). */
function useStudioFigures(areaId, on) {
  const [answers, setAnswers] = useState({});
  useEffect(() => {
    if (!on || !areaId || answers[areaId]) return;
    let alive = true;
    apiJson(`/api/goals?figures=${encodeURIComponent(areaId)}`)
      .catch((e) => ({ connected: false, message: e.message || "Could not ask Movez-Studio." }))
      .then((answer) => { if (alive) setAnswers((a) => ({ ...a, [areaId]: answer })); });
    return () => { alive = false; };
  }, [areaId, on, answers]);
  const answer = areaId ? answers[areaId] || null : null;
  return { loading: on && !!areaId && !answer, answer };
}

/**
 * A goal's number to reach (Goal.measure): where today's value comes from (typed in, timer hours, a Movez-Studio
 * figure of the area's organization), the target and its unit. `value` null = the goal has no number.
 */
export function MeasureFields({ value, onChange, area, disabled = false }) {
  const m = value;
  const areaId = idOf(area);
  const studio = useStudioFigures(areaId, m?.source === "studio");
  const set = (patch) => onChange({ ...m, ...patch });
  const figures = studio.answer?.connected ? studio.answer.figures : [];
  return (
    <div className="rounded-xl border border-edge p-3 space-y-3">
      <label className="flex items-center gap-2 text-sm font-semibold">
        <input type="checkbox" className="accent-primary" checked={!!m} disabled={disabled} onChange={(e) => onChange(e.target.checked ? { ...emptyMeasure } : null)} />
        Measure it with a number
        <HelpTip align="start">
          Give the goal a target, like 500 paying users or 40 focus hours. Its progress is then that number, read from
          what you type in, your timer, or the Movez-Studio organization linked to the goal&apos;s area.
        </HelpTip>
      </label>
      {m ? (
        <>
          <div className="flex gap-1 rounded-xl border border-edge p-1" role="radiogroup" aria-label="Where the number comes from">
            {MEASURE_SOURCES.map((s) => (
              <button key={s.key} type="button" role="radio" aria-checked={m.source === s.key} disabled={disabled}
                onClick={() => set({ source: s.key, ...(s.key === "timer" && !m.label ? { label: "hours" } : {}) })}
                className={`flex-1 rounded-lg px-2 py-1.5 text-xs ${m.source === s.key ? "bg-primary-soft text-primary font-semibold" : "text-fg-muted hover:bg-surface-hover"}`}>
                {s.label}
              </button>
            ))}
          </div>
          {m.source === "timer" ? (
            <div className="text-sm font-medium">
              <span>Hours counted</span>
              <Dropdown value={m.scope || "area"} onChange={(scope) => set({ scope })} block disabled={disabled} menuLabel="Hours counted" className="mt-1"
                triggerClassName="rounded-xl! bg-surface! px-3! py-2! hover:border-edge-strong"
                options={[{ value: "area", label: areaId ? "Timed on this goal's area" : "Timed on this goal's area (pick an area)" }, { value: "all", label: "All my focus hours" }]} />
            </div>
          ) : null}
          {m.source === "studio" ? (
            <div className="text-sm font-medium">
              <span>Studio number</span>
              {!areaId ? <p className="mt-1 text-xs text-fg-subtle">Pick the goal&apos;s area first: its Movez-Studio organization gives the number.</p>
                : studio.loading ? <p className="mt-1 text-xs text-fg-subtle">Asking Movez-Studio…</p>
                : !studio.answer?.connected ? <p className="mt-1 text-xs text-amber-500">{studio.answer?.message || "Movez-Studio isn't available."}</p>
                : <Dropdown value={m.figure || ""} onChange={(figure) => set({ figure, label: m.label || (figures.find((f) => f.id === figure)?.label || "").toLowerCase() })} block disabled={disabled} menuLabel="Studio number" className="mt-1"
                    triggerClassName="rounded-xl! bg-surface! px-3! py-2! hover:border-edge-strong" placeholder="Choose a number"
                    options={figures.map((f) => ({ value: f.id, label: f.label, hint: f.from }))} />}
            </div>
          ) : null}
          <div className={`grid gap-3 ${m.source === "typed" ? "grid-cols-3" : "grid-cols-2"}`}>
            {m.source === "typed" ? (
              <label className="text-sm font-medium">Now
                <input type="number" inputMode="decimal" className={`${fieldClass} mt-1`} value={m.value ?? ""} disabled={disabled} onChange={(e) => set({ value: e.target.value })} placeholder="0" />
              </label>
            ) : null}
            <label className="text-sm font-medium">Target
              <input type="number" inputMode="decimal" required min="0" step="any" className={`${fieldClass} mt-1`} value={m.target ?? ""} disabled={disabled} onChange={(e) => set({ target: e.target.value })} placeholder="500" />
            </label>
            <label className="text-sm font-medium">Unit
              <input type="text" maxLength={60} className={`${fieldClass} mt-1`} value={m.label || ""} disabled={disabled} onChange={(e) => set({ label: e.target.value })} placeholder="paying users" />
            </label>
          </div>
        </>
      ) : null}
    </div>
  );
}
