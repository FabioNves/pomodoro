"use client";

// The Plan, a section of Operations: every business's open work on one
// Gantt chart, from today. The schedule comes from planSchedule() in
// src/lib/business/engine.js: the critical path (CPM) of each business, then
// either one person working through everything in turn ("Just me", the
// default: critical work first) or textbook CPM with everything at its
// earliest start ("Parallel"). Hours of work become dates through the plan
// settings (hours a day, working days), saved per user.

import React, { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import toast from "react-hot-toast";
import Dropdown from "@/components/ui/Dropdown";
import { businessApi } from "@/lib/business/client";
import { planSchedule, addDays, formatHours } from "@/lib/business/engine";
import { phaseMeta } from "@/lib/business/phases";
import { localDay, shortDate, weekdayDate } from "@/lib/business/dates";
import { Segmented } from "@/components/notebook/notebookUi";
import { ActionButton, Panel, Spinner, IconAlert } from "@/components/business/businessUi";
import { HelpTip } from "@/components/business/IdeaTasks";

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
  }, [load]);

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

  const plan = useMemo(() => {
    if (!data) return null;
    const businesses = filter === "all" ? data.businesses : data.businesses.filter((b) => b.id === filter);
    return planSchedule({
      businesses,
      items: data.items,
      dependencies: data.dependencies,
      mode: data.settings.mode,
      hoursPerDay: data.settings.hoursPerDay,
      workdays: data.settings.workdays,
      today,
    });
  }, [data, filter, today]);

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
  const days = Math.max(7, Math.ceil(Math.max(0, ...visible.map((r) => r.slackEndOffset ?? r.endOffset))) + 2);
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
            options={[{ value: "all", label: "All businesses" }, ...data.businesses.map((b) => ({ value: b.id, label: b.name }))]}
            onChange={setFilter}
            compact
          />
        ) : null}
        <span className="flex-1" />
        <span className="text-sm text-fg tabular-nums whitespace-nowrap">
          Done <span className="font-semibold">{weekdayDate(plan.finishDay)}</span>
          <span className="text-fg-muted">
            {" "}
            · ~{formatHours(plan.totalHours)}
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
          the end date. Items with no time estimate take no time, so the plan ends too early; give them a time in the work item.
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
                      {showLabel(col) || col.i === 0 ? (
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
                      <div key={business.id}>
                        <button
                          type="button"
                          onClick={() => setCollapsed((prev) => ({ ...prev, [business.id]: !prev[business.id] }))}
                          className="relative flex items-center w-full text-left border-b border-edge bg-surface-2/40 hover:bg-surface-hover"
                          style={{ height: ROW }}
                          aria-expanded={!closed}
                        >
                          <span
                            className="sticky left-0 z-[5] shrink-0 h-full flex items-center gap-1.5 px-3 bg-surface border-r border-edge text-sm font-semibold text-fg"
                            style={{ width: "var(--gantt-label)" }}
                          >
                            <span className={`text-fg-subtle text-xs transition-transform ${closed ? "-rotate-90" : ""}`} aria-hidden="true">
                              ▾
                            </span>
                            <span className="truncate">{business.name}</span>
                          </span>
                          <span className="pl-3 text-xs text-fg-muted whitespace-nowrap tabular-nums">
                            {rows.length} open · ~{formatHours(business.hours)} · done {shortDate(business.finishDay)}
                          </span>
                        </button>
                        {closed
                          ? null
                          : rows.map((row) => {
                              const left = row.startOffset * dw;
                              const barWidth = Math.max(row.hours > 0 ? 6 : 0, (row.endOffset - row.startOffset) * dw);
                              const tone = row.critical ? "bg-danger/85" : "bg-primary/70";
                              return (
                                <Link
                                  key={row.id}
                                  href={`/operations?section=business&b=${row.business}&phase=${row.phase}&item=${row.id}`}
                                  className="relative flex items-center border-b border-edge/60 hover:bg-surface-hover group"
                                  style={{ height: ROW }}
                                  title={barTitle(row)}
                                >
                                  <span
                                    className="sticky left-0 z-[5] shrink-0 h-full flex items-center gap-2 px-3 bg-surface group-hover:bg-surface-hover border-r border-edge"
                                    style={{ width: "var(--gantt-label)" }}
                                  >
                                    <span
                                      className={`w-1.5 h-1.5 rounded-full shrink-0 ${
                                        row.status === "in_progress" ? "bg-primary" : row.critical ? "bg-danger" : "bg-edge"
                                      }`}
                                      aria-hidden="true"
                                    />
                                    <span className="truncate text-sm text-fg">{row.title}</span>
                                    <span className="hidden md:inline ml-auto text-[11px] text-fg-subtle shrink-0">{phaseMeta(row.phase)?.name}</span>
                                  </span>
                                  <span className="relative h-full" style={{ width }}>
                                    {row.slackEndOffset != null ? (
                                      <span
                                        className="absolute top-1/2 -translate-y-1/2 h-2 rounded-full bg-fg-subtle/20"
                                        style={{ left: left + barWidth, width: Math.max(0, row.slackEndOffset * dw - left - barWidth) }}
                                        aria-hidden="true"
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
                                        aria-label="No time estimate"
                                      />
                                    )}
                                  </span>
                                </Link>
                              );
                            })}
                      </div>
                    );
                  })}
              </div>
            </div>
          </div>
        ) : (
          <p className="px-4 py-10 text-center text-sm text-fg-muted">
            {plan.rows.length
              ? "None of the open work has a time estimate yet. Give work items a time, or show the ones without."
              : "No open work. Plan an idea from the Inbox, or add work items to a business."}
          </p>
        )}
      </Panel>
    </div>
  );
}
