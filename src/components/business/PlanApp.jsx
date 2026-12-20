"use client";

// The Plan, a section of Operations: every area's open work on one Gantt
// chart, from today. The groups come from GET /api/business/schedule: areas
// (Planner projects) with their Planner tasks, grouped by project (milestone),
// plus any business with no area and its old work items. The schedule comes from planSchedule() in
// src/lib/business/engine.js: the critical path (CPM) of each business, then
// either one person working through everything in turn ("Just me", the
// default: critical work first) or textbook CPM with everything at its
// earliest start ("Parallel"). Hours of work become dates through the plan
// settings (hours a day, working days), saved per user.
//
// PERT on top: the three time guesses of each item give every finish a
// spread, so each business and the whole plan show a 90% date (the one to
// promise) beside the expected one, drawn as a faint band; a business with a
// "done by" date shows the chance of making it and a line on the chart.

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import toast from "react-hot-toast";
import Dropdown from "@/components/ui/Dropdown";
import { businessApi } from "@/lib/business/client";
import { planSchedule, addDays, daysBetween, formatHours, normaliseEstimate } from "@/lib/business/engine";
import { phaseMeta } from "@/lib/business/phases";
import { localDay, shortDate, weekdayDate } from "@/lib/business/dates";
import { Segmented } from "@/components/notebook/notebookUi";
import { ActionButton, Panel, Spinner, IconAlert, IconExternal } from "@/components/business/businessUi";
import { HelpTip } from "@/components/business/IdeaTasks";
import { OutLink } from "@/components/business/LinkField";
import StudioStatusDialog from "@/components/business/StudioStatusDialog";
import CrashDialog from "@/components/business/CrashDialog";
import { studioOrgFor, studioSummary } from "@/lib/business/studio";

const HOURS = [1, 2, 3, 4, 5, 6, 8].map((h) => ({ value: h, label: `${h} h a day` }));
const WEEKS = [
  { value: "1,2,3,4,5", label: "Mon–Fri" },
  { value: "1,2,3,4,5,6", label: "Mon–Sat" },
  { value: "0,1,2,3,4,5,6", label: "Every day" },
];
const MODES = [
  { value: "solo", label: "Just me" },
  { value: "parallel", label: "Parallel" },
];
const ROW = 34;

function dayWidthFor(days) {
  if (days <= 21) return 40;
  if (days <= 60) return 24;
  return 14;
}

/** The chance of making a target, as words and a colour. */
function chanceTone(chance) {
  if (chance >= 0.9) return "border-success/40 bg-success/10 text-success";
  if (chance >= 0.5) return "border-warning/40 bg-warning/10 text-warning";
  return "border-danger/40 bg-danger/10 text-danger";
}
const chanceLine = (chance) => (chance >= 0.9 ? "bg-success" : chance >= 0.5 ? "bg-warning" : "bg-danger");
const percent = (chance) => (chance > 0.995 ? ">99%" : chance < 0.005 ? "<1%" : `${Math.round(chance * 100)}%`);

/** The "done by" date of a business: a chip with the chance, a date field while editing. */
function TargetChip({ business, onSave }) {
  const [editing, setEditing] = useState(false);
  const [value, setValue] = useState("");
  const skip = useRef(false);
  const open = () => {
    setValue(business.target || "");
    skip.current = false;
    setEditing(true);
  };
  // Saved when the field is left, so typing a year digit by digit does not save odd dates.
  const commit = () => {
    setEditing(false);
    if (skip.current) return;
    if (/^(19|20)\d{2}-\d{2}-\d{2}$/.test(value) && value !== business.target) onSave(value);
  };
  if (editing) {
    return (
      <span className="flex items-center gap-1">
        <input
          type="date"
          autoFocus
          value={value}
          onChange={(e) => setValue(e.target.value)}
          onBlur={commit}
          onKeyDown={(e) => {
            if (e.key === "Enter") e.currentTarget.blur();
            if (e.key === "Escape") {
              skip.current = true;
              e.currentTarget.blur();
            }
          }}
          className="px-2 py-0.5 rounded-md bg-surface-2 border border-edge text-xs text-fg outline-none focus:border-focus"
          aria-label={`Done by date for ${business.name}`}
        />
        {business.target ? (
          <button
            type="button"
            onMouseDown={(e) => {
              e.preventDefault();
              skip.current = true;
            }}
            onClick={() => {
              setEditing(false);
              onSave(null);
            }}
            className="px-2 py-0.5 rounded-md text-xs text-fg-muted hover:text-fg hover:bg-surface-hover"
          >
            Clear
          </button>
        ) : null}
      </span>
    );
  }
  if (!business.target) {
    return (
      <button type="button" onClick={open} className="px-2 py-0.5 rounded-full text-xs text-fg-subtle hover:text-fg hover:bg-surface-hover whitespace-nowrap">
        + Done by…
      </button>
    );
  }
  return (
    <button
      type="button"
      onClick={open}
      className={`px-2 py-0.5 rounded-full border text-xs font-semibold whitespace-nowrap tabular-nums ${chanceTone(business.chance ?? 1)}`}
      title={`Chance of being done by the end of ${weekdayDate(business.target)}`}
    >
      By {shortDate(business.target)} · {percent(business.chance ?? 1)}
    </button>
  );
}

const SUB_ROW = 24;

// A group's rows in the order drawn: work outside projects first, then each
// project as a light sub-header followed by its rows.
function orderedRows(rows, projects, groupId) {
  const out = rows.filter((row) => !row.project || !projects.some((p) => p.id === row.project)).map((row) => ({ row }));
  for (const project of projects.filter((p) => p.business === groupId)) {
    const mine = rows.filter((row) => row.project === project.id);
    if (!mine.length) continue;
    out.push({ project });
    for (const row of mine) out.push({ row });
  }
  return out;
}

function barTitle(row) {
  const parts = [
    row.title,
    row.hours > 0 ? `${weekdayDate(row.startDay)} → ${weekdayDate(row.endDay)} · ~${formatHours(row.hours)}` : `${weekdayDate(row.startDay)} · no time estimate`,
    `Earliest start ${formatHours(row.es)} in, latest ${formatHours(row.ls)} in · slack ${formatHours(row.slack)}`,
  ];
  if (row.critical) parts.push("On the critical path: a delay here delays the end");
  return parts.join("\n");
}

export default function PlanApp() {
  const [data, setData] = useState(null);
  const [loadError, setLoadError] = useState(null);
  const [filter, setFilter] = useState("all");
  const [showMissing, setShowMissing] = useState(false);
  const [collapsed, setCollapsed] = useState({});
  // movez-studio status (read only); the Plan works without it.
  const [studio, setStudio] = useState(null);
  const [studioOpen, setStudioOpen] = useState(null);
  const [crashFor, setCrashFor] = useState(null);
  const today = localDay();

  const load = useCallback(async () => {
    setLoadError(null);
    try {
      setData(await businessApi("/api/business/schedule"));
    } catch (e) {
      setLoadError(e.message || "Could not load the plan.");
    }
  }, []);

  useEffect(() => {
    load();
    businessApi("/api/business/studio")
      .then(setStudio)
      .catch(() => setStudio(null));
  }, [load]);

  const groupOf = (id) => data?.businesses.find((b) => b.id === id) || null;

  // The Studio org of a group's linked business (none without one).
  const orgOf = (id) => {
    const group = groupOf(id);
    if (!studio?.connected || !group?.businessId) return null;
    return studioOrgFor({ name: group.businessName || group.name, studioOrg: group.studioOrg }, studio.orgs);
  };

  // Where each row comes from: a Planner task or an old work item.
  const sourceById = useMemo(() => new Map((data?.items || []).map((item) => [item.id, item])), [data]);

  // The "done by" date lives on the group's linked business.
  const saveTarget = async (groupId, target) => {
    const businessId = groupOf(groupId)?.businessId;
    if (!businessId) return;
    try {
      const res = await businessApi("/api/business", { method: "PATCH", body: { id: businessId, target } });
      setData((prev) => ({
        ...prev,
        businesses: prev.businesses.map((b) => (b.businessId === businessId ? { ...b, target: res.business.target } : b)),
      }));
    } catch (e) {
      toast.error(e.message || "Could not save the date.");
    }
  };

  const saveSettings = async (patch) => {
    const before = data.settings;
    setData((prev) => ({ ...prev, settings: { ...prev.settings, ...patch } }));
    try {
      const res = await businessApi("/api/business/schedule", { method: "PUT", body: patch });
      setData((prev) => ({ ...prev, settings: res.settings }));
    } catch (e) {
      setData((prev) => ({ ...prev, settings: before }));
      toast.error(e.message || "Could not save the setting.");
    }
  };

  const planInput = useMemo(() => {
    if (!data) return null;
    return {
      businesses: filter === "all" ? data.businesses : data.businesses.filter((b) => b.id === filter),
      projects: data.projects || [],
      items: data.items,
      dependencies: data.dependencies,
      mode: data.settings.mode,
      hoursPerDay: data.settings.hoursPerDay,
      workdays: data.settings.workdays,
      today,
    };
  }, [data, filter, today]);
  const plan = useMemo(() => (planInput ? planSchedule(planInput) : null), [planInput]);

  // Saves the rushed estimates the Speed-up dialog worked out.
  const applyCrash = async (estimates) => {
    try {
      const saved = await Promise.all(
        [...estimates].map(async ([id, estimate]) => {
          const isTask = sourceById.get(id)?.source === "task";
          const res = await businessApi(isTask ? "/api/business/tasks" : "/api/business/items", {
            method: "PATCH",
            body: { id, estimate: normaliseEstimate(estimate) },
          });
          return [id, (isTask ? res.task : res.item)?.estimate ?? normaliseEstimate(estimate)];
        }),
      );
      const byId = new Map(saved);
      setData((prev) => ({ ...prev, items: prev.items.map((item) => (byId.has(item.id) ? { ...item, estimate: byId.get(item.id) } : item)) }));
      toast.success(`Rushed times saved on ${saved.length} task${saved.length === 1 ? "" : "s"}.`);
      return true;
    } catch (e) {
      toast.error(e.message || "Could not save the times.");
      load();
      return false;
    }
  };

  if (loadError) {
    return (
      <Panel className="p-5 mx-3 md:mx-0 flex items-center gap-3">
        <IconAlert className="w-5 h-5 text-danger shrink-0" />
        <p className="flex-1 text-sm text-fg">{loadError}</p>
        <ActionButton size="sm" onClick={load}>
          Try again
        </ActionButton>
      </Panel>
    );
  }
  if (!data || !plan) {
    return (
      <div className="flex items-center justify-center gap-2 py-16 text-sm text-fg-muted">
        <Spinner className="w-4 h-4" /> Working out the plan…
      </div>
    );
  }

  const { settings } = data;
  const visible = plan.rows.filter((row) => showMissing || !row.missing);
  const targetOffset = (day) => (day ? daysBetween(today, day) + 1 : null);
  const days = Math.max(
    7,
    Math.ceil(
      Math.max(
        0,
        ...visible.map((r) => r.slackEndOffset ?? r.endOffset),
        ...plan.businesses.filter((b) => b.open).map((b) => Math.max(b.finish90Offset, Math.min(targetOffset(b.target) ?? 0, 400))),
      ),
    ) + 2,
  );
  // Phones get narrower days, so more of the plan fits before scrolling.
  const narrow = typeof window !== "undefined" && window.innerWidth < 768;
  const dw = narrow ? Math.min(24, dayWidthFor(days)) : dayWidthFor(days);
  const width = days * dw;
  const working = new Set(settings.workdays);
  const columns = Array.from({ length: days }, (_, i) => {
    const day = addDays(today, i);
    const date = new Date(`${day}T12:00:00`);
    return { i, day, weekday: date.getDay(), date: date.getDate(), first: date.getDate() === 1 };
  });
  const showLabel = (col) => (dw >= 24 ? true : col.weekday === 1);
  const monthOfToday = new Date(`${today}T12:00:00`).toLocaleDateString(undefined, { month: "long", year: "numeric" });
  const criticalCount = visible.filter((r) => r.critical).length;

  return (
    <div className="px-3 md:px-0 space-y-3" data-testid="plan-app">
      <Panel className="p-3 flex flex-wrap items-center gap-2">
        <Segmented value={settings.mode} options={MODES} onChange={(mode) => saveSettings({ mode })} size="md" label="Schedule" />
        <Dropdown value={settings.hoursPerDay} options={HOURS} onChange={(hoursPerDay) => saveSettings({ hoursPerDay })} compact />
        <Dropdown
          value={settings.workdays.join(",")}
          options={WEEKS}
          onChange={(value) => saveSettings({ workdays: value.split(",").map(Number) })}
          compact
        />
        {data.businesses.length > 1 ? (
          <Dropdown
            value={filter}
            options={[{ value: "all", label: "All areas" }, ...data.businesses.map((b) => ({ value: b.id, label: b.name }))]}
            onChange={setFilter}
            compact
          />
        ) : null}
        <span className="flex-1" />
        <span className="flex flex-col md:items-end leading-tight tabular-nums whitespace-nowrap">
          <span className="text-sm text-fg">
            Done <span className="font-semibold" title={weekdayDate(plan.finishDay)}>{shortDate(plan.finishDay)}</span>
            {plan.finish90Day !== plan.finishDay ? (
              <span className="text-fg-muted">
                {" "}
                · 90% <span className="font-semibold text-fg" title={`90% sure to be done by ${weekdayDate(plan.finish90Day)}`}>{shortDate(plan.finish90Day)}</span>
              </span>
            ) : null}
          </span>
          <span className="text-xs text-fg-muted">
            ~{formatHours(plan.totalHours)}
            {criticalCount ? ` · ${criticalCount} critical` : ""}
          </span>
        </span>
        {plan.missing ? (
          <button
            type="button"
            onClick={() => setShowMissing((v) => !v)}
            className={`px-2.5 py-1 rounded-full border text-xs font-semibold whitespace-nowrap ${
              showMissing ? "border-warning/40 bg-warning/10 text-warning" : "border-edge bg-surface-2 text-fg-muted hover:text-fg"
            }`}
            aria-pressed={showMissing}
          >
            {plan.missing} without time
          </button>
        ) : null}
        <HelpTip>
          Just me: you do one thing at a time, work in progress first, then whatever is on a critical path. Parallel: the textbook critical
          path method, every task at its earliest start, with its slack drawn faint behind it. Red bars are critical: a delay there moves
          the end date. The faint band after an area runs to its 90% date: give best and worst cases to tasks and the band shows how
          sure the plan is; promise the 90% date, not the expected one. Each project shows its own dates and, with a done-by date, its
          chance. Set a &quot;done by&quot; date on an area with a business to see the chance of making it; below 90%, Speed up shows the
          cheapest tasks to rush. Studio opens the business&apos;s movez-studio org status. Tasks with no time estimate take no time, so the
          plan ends too early; give them a time in the task.
        </HelpTip>
      </Panel>

      <Panel className="overflow-hidden">
        {visible.length ? (
          <div className="overflow-x-auto [--gantt-label:136px] md:[--gantt-label:260px]" data-testid="gantt">
            <div className="relative" style={{ width: `calc(var(--gantt-label) + ${width}px)` }}>

              {/* Day header */}
              <div className="flex sticky top-0 z-10 bg-surface border-b border-edge" style={{ height: 36 }}>
                <div className="sticky left-0 z-20 shrink-0 bg-surface border-r border-edge flex items-center px-3 text-xs text-fg-muted" style={{ width: "var(--gantt-label)" }}>
                  {monthOfToday}
                </div>
                <div className="relative" style={{ width }}>
                  {columns.map((col) => (
                    <div
                      key={col.i}
                      className={`absolute top-0 bottom-0 flex flex-col justify-center text-[11px] leading-tight tabular-nums ${
                        col.i === 0 ? "text-primary font-semibold" : working.has(col.weekday) ? "text-fg-muted" : "text-fg-subtle"
                      }`}
                      style={{ left: col.i * dw, width: dw }}
                    >
                      {col.first && col.i !== 0 && dw < 40 ? (
                        // Too narrow for "1 Jan" on one line: the month above the date.
                        <>
                          <span className="pl-1 whitespace-nowrap text-fg">{new Date(`${col.day}T12:00:00`).toLocaleDateString(undefined, { month: "short" })}</span>
                          <span className="pl-1">{col.date}</span>
                        </>
                      ) : showLabel(col) || col.i === 0 ? (
                        <span className="pl-1 whitespace-nowrap">
                          {col.i === 0 && dw >= 40 ? "Today" : col.first ? shortDate(col.day) : col.date}
                        </span>
                      ) : null}
                    </div>
                  ))}
                </div>
              </div>

              {/* Rows */}
              <div className="relative">
                {/* Days off, shaded behind the bars */}
                <div className="absolute inset-y-0 pointer-events-none" style={{ left: "var(--gantt-label)", width }} aria-hidden="true">
                  {columns
                    .filter((col) => !working.has(col.weekday))
                    .map((col) => (
                      <div key={col.i} className="absolute inset-y-0 bg-surface-2/70" style={{ left: col.i * dw, width: dw }} />
                    ))}
                  <div className="absolute inset-y-0 w-px bg-primary/60" style={{ left: 0 }} />
                </div>

                {plan.businesses
                  .filter((b) => b.open)
                  .map((business) => {
                    const rows = visible.filter((row) => row.business === business.id);
                    if (!rows.length) return null;
                    const closed = collapsed[business.id];
                    return (
                      <div key={business.id} className="relative">
                        <div className="relative flex items-center border-b border-edge bg-surface-2/40" style={{ height: ROW }}>
                          <button
                            type="button"
                            onClick={() => setCollapsed((prev) => ({ ...prev, [business.id]: !prev[business.id] }))}
                            className="sticky left-0 z-[5] shrink-0 h-full flex items-center gap-1.5 px-3 bg-surface hover:bg-surface-hover border-r border-edge text-sm font-semibold text-fg text-left"
                            style={{ width: "var(--gantt-label)" }}
                            aria-expanded={!closed}
                          >
                            <span className={`text-fg-subtle text-xs transition-transform ${closed ? "-rotate-90" : ""}`} aria-hidden="true">
                              ▾
                            </span>
                            <span className="truncate">{business.name}</span>
                          </button>
                          <span className="flex items-center gap-2 pl-3 text-xs text-fg-muted whitespace-nowrap tabular-nums">
                            <span>
                              {rows.length} open · ~{formatHours(business.hours)} · done {shortDate(business.finishDay)}
                              {business.finish90Day !== business.finishDay ? ` · 90% ${shortDate(business.finish90Day)}` : ""}
                            </span>
                            {groupOf(business.id)?.businessId ? (
                              <TargetChip business={business} onSave={(target) => saveTarget(business.id, target)} />
                            ) : null}
                            {groupOf(business.id)?.businessId && business.target && business.chance != null && business.chance < 0.9 ? (
                              <button
                                type="button"
                                onClick={() => setCrashFor(business.id)}
                                className="px-2 py-0.5 rounded-full border border-edge bg-surface-2 text-xs font-semibold text-fg hover:border-edge-strong whitespace-nowrap"
                              >
                                Speed up
                              </button>
                            ) : null}
                            {orgOf(business.id) ? (
                              <button
                                type="button"
                                onClick={() => setStudioOpen(business.id)}
                                className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full border border-edge bg-surface-2 text-xs text-fg-muted hover:text-fg hover:border-edge-strong"
                              >
                                <span className="font-semibold text-fg">Studio</span>
                                {studioSummary(orgOf(business.id)) ? ` · ${studioSummary(orgOf(business.id))}` : ""}
                              </button>
                            ) : null}
                            {business.link ? (
                              <OutLink
                                link={business.link}
                                className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs text-primary hover:bg-surface-hover max-w-[12rem]"
                                aria-label={`Open ${business.link.label}`}
                              />
                            ) : null}
                          </span>
                        </div>
                        {closed
                          ? null
                          : orderedRows(rows, plan.projects, business.id).map((entry) => {
                              if (entry.project) {
                                const project = entry.project;
                                return (
                                  <div key={`p-${project.id}`} className="relative flex items-center border-b border-edge/60" style={{ height: SUB_ROW }}>
                                    <span
                                      className="sticky left-0 z-[5] shrink-0 h-full flex items-center pl-6 pr-2 bg-surface border-r border-edge text-xs font-semibold text-fg-muted"
                                      style={{ width: "var(--gantt-label)" }}
                                    >
                                      <span className="truncate">{project.name}</span>
                                    </span>
                                    <span className="pl-3 text-[11px] text-fg-subtle whitespace-nowrap tabular-nums">
                                      done {shortDate(project.finishDay)}
                                      {project.finish90Day && project.finish90Day !== project.finishDay ? ` · 90% ${shortDate(project.finish90Day)}` : ""}
                                      {project.target ? (
                                        <span className={`ml-1.5 px-1.5 py-px rounded-full border font-semibold ${chanceTone(project.chance ?? 1)}`}>
                                          By {shortDate(project.target)} · {percent(project.chance ?? 1)}
                                        </span>
                                      ) : null}
                                    </span>
                                  </div>
                                );
                              }
                              const { row } = entry;
                              const left = row.startOffset * dw;
                              const barWidth = Math.max(row.hours > 0 ? 6 : 0, (row.endOffset - row.startOffset) * dw);
                              const tone = row.critical ? "bg-danger/85" : "bg-primary/70";
                              const source = sourceById.get(row.id);
                              const isTask = source?.source === "task";
                              // A task opens its area; an old checklist item (not moved yet) the areas.
                              const href = isTask && (source.areaId || row.business)
                                ? `/operations?section=areas&view=area&area=${source.areaId || row.business}`
                                : "/operations?section=areas";
                              return (
                                <div key={row.id} className="relative flex items-center border-b border-edge/60 hover:bg-surface-hover group" style={{ height: ROW }}>
                                  <span
                                    className="sticky left-0 z-[5] shrink-0 h-full flex items-center gap-1 pr-1 bg-surface group-hover:bg-surface-hover border-r border-edge"
                                    style={{ width: "var(--gantt-label)" }}
                                  >
                                    <Link href={href} title={barTitle(row)} className="min-w-0 flex-1 h-full flex items-center gap-2 pl-3">
                                      <span
                                        className={`w-1.5 h-1.5 rounded-full shrink-0 ${
                                          row.status === "in_progress" ? "bg-primary" : row.critical ? "bg-danger" : "bg-edge"
                                        }`}
                                        aria-hidden="true"
                                      />
                                      <span className="truncate text-sm text-fg">{row.title}</span>
                                      {isTask ? null : (
                                        <span className="hidden md:inline ml-auto text-[11px] text-fg-subtle shrink-0">{phaseMeta(row.phase)?.name}</span>
                                      )}
                                    </Link>
                                    {row.link ? (
                                      <OutLink
                                        link={row.link}
                                        className="shrink-0 p-1 rounded-md text-fg-subtle hover:text-primary hover:bg-surface-2"
                                        aria-label={`Open ${row.link.label}`}
                                      >
                                        <IconExternal className="w-3.5 h-3.5" />
                                      </OutLink>
                                    ) : null}
                                  </span>
                                  <Link href={href} tabIndex={-1} aria-hidden="true" title={barTitle(row)} className="relative h-full" style={{ width }}>
                                    {row.slackEndOffset != null ? (
                                      <span
                                        className="absolute top-1/2 -translate-y-1/2 h-2 rounded-full bg-fg-subtle/20"
                                        style={{ left: left + barWidth, width: Math.max(0, row.slackEndOffset * dw - left - barWidth) }}
                                      />
                                    ) : null}
                                    {row.hours > 0 ? (
                                      <span
                                        className={`absolute top-1/2 -translate-y-1/2 h-4 rounded-md ${tone} ${
                                          row.status === "in_progress" ? "ring-2 ring-fg/40" : ""
                                        }`}
                                        style={{ left, width: barWidth }}
                                      />
                                    ) : (
                                      <span
                                        className="absolute top-1/2 w-2.5 h-2.5 -translate-y-1/2 -translate-x-1/2 rotate-45 border-2 border-warning bg-surface"
                                        style={{ left: left + 5 }}
                                      />
                                    )}
                                  </Link>
                                </div>
                              );
                            })}
                        {closed ? null : (
                          // The business's end: a band from the expected date to the 90% date, and its "done by" line.
                          <div
                            className="absolute bottom-0 pointer-events-none"
                            style={{ top: ROW, left: "var(--gantt-label)", width }}
                            aria-hidden="true"
                          >
                            {business.finish90Offset - business.finishOffset > 0.02 ? (
                              <div
                                className="absolute inset-y-0 bg-fg/[0.08] border-r-2 border-dashed border-fg-subtle/60"
                                style={{ left: business.finishOffset * dw, width: (business.finish90Offset - business.finishOffset) * dw }}
                              />
                            ) : null}
                            {business.target && targetOffset(business.target) > 0 ? (
                              <div
                                className={`absolute inset-y-0 w-0.5 ${chanceLine(business.chance ?? 1)}`}
                                style={{ left: Math.min(targetOffset(business.target), days) * dw - 1 }}
                              />
                            ) : null}
                          </div>
                        )}
                      </div>
                    );
                  })}
              </div>
            </div>
          </div>
        ) : (
          <p className="px-4 py-10 text-center text-sm text-fg-muted">
            {plan.rows.length
              ? "None of the open work has a time estimate yet. Give tasks a time, or show the ones without."
              : "No open work. Plan an idea from the Inbox, or give tasks in an area a time estimate."}
          </p>
        )}
      </Panel>
      <CrashDialog
        business={crashFor ? groupOf(crashFor) : null}
        input={crashFor ? planInput : null}
        onApply={applyCrash}
        onClose={() => setCrashFor(null)}
      />
      <StudioStatusDialog
        business={studioOpen ? { ...groupOf(studioOpen), name: groupOf(studioOpen)?.businessName || groupOf(studioOpen)?.name } : null}
        org={studioOpen ? orgOf(studioOpen) : null}
        onClose={() => setStudioOpen(null)}
      />
    </div>
  );
}
