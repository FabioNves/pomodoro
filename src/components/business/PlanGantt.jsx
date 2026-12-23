"use client";

/*
 * The Timeline's Gantt chart (PlanApp owns the data, the schedule and the
 * dialogs; this draws it):
 *
 * - a table (name, hours) beside the bars, and a zoom (Days | Weeks |
 *   Months, beside Filter); the chart starts at the start of this week, so
 *   today has a line;
 * - an area is a row tinted in its colour, with its stripe on the left and
 *   how far it is done in a small pill where its work ends; its projects
 *   are in shades of that colour, tasks in their project's; a project is
 *   filled as far as it is done and only that percentage is written after
 *   it; the dates the user typed are diamonds (red when the likely date is
 *   later);
 * - lines from a task to the ones that wait on it, drawn behind the bars;
 * - a hover card on every bar (`useHoverTip`): the dates, the 90% date, how
 *   the likely date compares with the typed one, and which tasks are done;
 * - clicking a project (its name or bar) or a task opens that project in a
 *   window to work on it (`t.openBlock` / `t.openerOfRow`, AreasApp's
 *   ProjectModal); the chevron folds a project's tasks.
 *
 * The lines are a setting (Filter → Lines): "always", thin neutral elbows
 * with round corners and no arrowhead, or "hover", faint dashed lines where
 * pointing at a bar lights up its whole chain (what it waits on and what
 * waits on it) and fades the rest. The zoom it opens in is a setting too.
 *
 * Everything comes from `t`, the Plan's own derived data (PlanApp), so the
 * schedule, filters and folding are PlanApp's.
 */

import React, { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { addDays, daysBetween, formatHours } from "@/lib/business/engine";
import { shortDate, weekdayDate } from "@/lib/business/dates";
import { getWeekStartOf } from "@/utils/timeUtils";
import { useHoverTip } from "@/components/ui/HoverTip";
import { IconArea, IconProject, IconTask } from "@/components/areas/AreaIcons";

/* ── zoom and lines ────────────────────────────────── */

export const ZOOMS = [
  { value: "days", label: "Days" },
  { value: "weeks", label: "Weeks" },
  { value: "months", label: "Months" },
];
export const LINE_MODES = [
  { value: "always", label: "Always" },
  { value: "hover", label: "On hover" },
];

/** A device preference in localStorage, read after mount. */
export function useStored(key, allowed, initial) {
  const [value, setValue] = useState(initial);
  useEffect(() => {
    try {
      const saved = localStorage.getItem(key);
      if (allowed.includes(saved)) setValue(saved);
    } catch {}
  }, [key]); // allowed is a fresh array each render
  const pick = useCallback(
    (next) => {
      setValue(next);
      try {
        localStorage.setItem(key, next);
      } catch {}
    },
    [key],
  );
  return [value, pick];
}
// What the chart opens in, and how its lines are drawn (Filter).
export const usePlanZoomDefault = () => useStored("pomo.planZoom", ZOOMS.map((z) => z.value), "weeks");
export const usePlanLines = () => useStored("pomo.planLines", LINE_MODES.map((m) => m.value), "always");

/* ── line shapes ───────────────────────────────────── */

const R = 5; // corner radius

/** Forward, down, forward, with round corners. */
function elbow(x0, y0, xm, y1, x1) {
  const s = y1 > y0 ? 1 : -1;
  const r = Math.max(0, Math.min(R, Math.abs(y1 - y0) / 2, xm - x0, x1 - xm));
  return `M${x0},${y0} H${xm - r} Q${xm},${y0} ${xm},${y0 + s * r} V${y1 - s * r} Q${xm},${y1} ${xm + r},${y1} H${x1}`;
}
/** Down from under a bar, then forward (when the next starts right away). */
function drop(x, y0, y1, x1) {
  const s = y1 > y0 ? 1 : -1;
  const r = Math.max(0, Math.min(R, Math.abs(y1 - y0) / 2, x1 - x));
  return `M${x},${y0} V${y1 - s * r} Q${x},${y1} ${x + r},${y1} H${x1}`;
}
/* ── colours: the area's, its projects in shades of it ── */

// The hex of each area colour key (src/lib/projectColors.js, the -500 tones).
const AREA_HEX = { blue: "#3b82f6", green: "#22c55e", red: "#ef4444", orange: "#f97316", purple: "#a855f7", gray: "#6b7280" };

function hslOf(hex) {
  const n = parseInt(hex.slice(1), 16);
  const r = ((n >> 16) & 255) / 255;
  const g = ((n >> 8) & 255) / 255;
  const b = (n & 255) / 255;
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const l = (max + min) / 2;
  if (max === min) return { h: 0, s: 0, l: l * 100 };
  const d = max - min;
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  const h = max === r ? (g - b) / d + (g < b ? 6 : 0) : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return { h: h * 60, s: s * 100, l: l * 100 };
}
const css = (c, a = 1) => `hsl(${Math.round(c.h)} ${Math.round(c.s)}% ${Math.round(c.l)}% / ${a})`;
/** Project `i` of `n` in an area: from a deeper to a lighter tone of its colour. */
const shade = (base, i, n) => ({ ...base, l: n <= 1 ? Math.min(62, base.l + 4) : 44 + (i / (n - 1)) * 28 });
const looseOf = (base) => ({ h: base.h, s: Math.min(base.s, 18), l: 60 });

/* ── sizes ─────────────────────────────────────────── */

const ROWS = { area: 36, project: 38, task: 32 };
const LABEL = [170, 330]; // the name column on a phone, and wider
const ZOOM_DW = { days: 34, weeks: 15, months: 4.5 };
const AFTER = 110; // room after the last bar for its label

function useWidth() {
  const [width, setWidth] = useState(0);
  const observer = useRef(null);
  const ref = useCallback((el) => {
    observer.current?.disconnect();
    if (!el) return;
    const read = () => setWidth(el.clientWidth);
    observer.current = new ResizeObserver(read);
    observer.current.observe(el);
    read();
  }, []);
  return [ref, width];
}

const pctOf = (p) => (p?.total ? Math.round((p.done / p.total) * 100) : null);
const overBy = (endDay, dates) => (endDay && dates?.end && endDay > dates.end ? daysBetween(dates.end, endDay) : 0);
const plural = (n, word) => `${n} ${word}${n === 1 ? "" : "s"}`;

function Chevron({ open, hidden = false }) {
  return (
    <span className={`w-3 shrink-0 text-fg-subtle text-[10px] transition-transform ${open ? "" : "-rotate-90"} ${hidden ? "invisible" : ""}`} aria-hidden="true">
      ▾
    </span>
  );
}

function Diamond({ x, late }) {
  return (
    <span
      className={`absolute z-[3] top-1/2 w-2.5 h-2.5 -translate-x-1/2 -translate-y-1/2 rotate-45 border-2 pointer-events-none ${late ? "border-danger bg-danger/30" : "border-fg/70 bg-surface"}`}
      style={{ left: x }}
      aria-hidden="true"
    />
  );
}

/* ── hover cards ───────────────────────────────────── */

function TipRow({ label, children }) {
  return (
    <div className="flex gap-3">
      <span className="w-[76px] shrink-0 text-fg-muted">{label}</span>
      <span className="min-w-0 tabular-nums">{children}</span>
    </div>
  );
}

function DateVerdict({ endDay, dates }) {
  if (!dates?.end) return null;
  const over = overBy(endDay, dates);
  return (
    <TipRow label="Your date">
      {weekdayDate(dates.end)}
      {endDay ? (
        over ? <span className="ml-1.5 font-semibold text-danger">{plural(over, "day")} late</span> : <span className="ml-1.5 font-semibold text-success">in time</span>
      ) : null}
    </TipRow>
  );
}

const OPEN_SHOWN = 8;

function ProjectTip({ block, colour, areaName }) {
  const { span, progress } = block;
  const pct = pctOf(progress);
  const doneTitles = progress?.doneTitles || [];
  const moreDone = (progress?.done || 0) - doneTitles.length;
  const open = [...block.rows].sort((a, b) => (a.status === "in_progress" ? -1 : 0) - (b.status === "in_progress" ? -1 : 0) || a.startOffset - b.startOffset);
  return (
    <div className="space-y-2.5">
      <div>
        <div className="flex items-start gap-2">
          <IconProject className="mt-0.5 w-4 h-4 shrink-0" style={{ color: css(colour) }} />
          <span className="flex-1 font-semibold text-sm leading-snug">{block.name}</span>
          {pct != null ? <span className="shrink-0 font-semibold tabular-nums">{pct}%</span> : null}
        </div>
        <div className="ml-[18px] text-fg-muted">{areaName}</div>
        {pct != null ? (
          <div className="mt-1.5 ml-[18px] h-1.5 rounded-full bg-surface-2 overflow-hidden">
            <div className="h-full rounded-full" style={{ width: `${pct}%`, background: css(colour) }} />
          </div>
        ) : null}
      </div>
      <div className="space-y-1">
        {span ? (
          <TipRow label="Likely">
            {shortDate(span.startDay)} → <span className="font-semibold">{weekdayDate(span.endDay)}</span>
          </TipRow>
        ) : (
          <TipRow label="Likely">No time estimates yet</TipRow>
        )}
        {span && block.finish90Day ? <TipRow label="90% sure by">{weekdayDate(block.finish90Day)}</TipRow> : null}
        <DateVerdict endDay={span?.endDay} dates={block.dates} />
        {block.hours > 0 ? <TipRow label="Work left">~{formatHours(block.hours)} · {plural(block.rows.length, "open task")}</TipRow> : null}
      </div>
      {doneTitles.length || open.length ? (
        <ul className="pt-2 border-t border-edge space-y-1">
          {doneTitles.map((title, n) => (
            <li key={`d${n}`} className="flex items-start gap-2 text-fg-muted">
              <span className="w-3.5 shrink-0 text-success font-bold" aria-label="Done">✓</span>
              <span className="flex-1 line-through decoration-fg-subtle/60">{title}</span>
            </li>
          ))}
          {moreDone > 0 ? <li className="pl-[22px] text-fg-subtle">+{moreDone} more done</li> : null}
          {open.slice(0, OPEN_SHOWN).map((row) => (
            <li key={row.id} className="flex items-start gap-2">
              <span className="w-3.5 shrink-0 flex justify-center pt-[3px]" aria-hidden="true">
                <span className={`w-2 h-2 rounded-full ${row.status === "in_progress" ? "bg-primary" : "border border-fg-muted"}`} />
              </span>
              <span className="flex-1">{row.title}</span>
              <span className={`shrink-0 tabular-nums ${row.hours > 0 ? "text-fg-muted" : "text-warning"}`}>
                {row.status === "in_progress" ? "doing · " : ""}
                {row.hours > 0 ? shortDate(row.endDay) : "no time"}
              </span>
            </li>
          ))}
          {open.length > OPEN_SHOWN ? <li className="pl-[22px] text-fg-subtle">+{open.length - OPEN_SHOWN} more open</li> : null}
        </ul>
      ) : null}
    </div>
  );
}

function TaskTip({ row, colour, t, projectName, areaName }) {
  const dates = t.datesOfRow(row);
  const waits = t.dependencies.filter((d) => d.item === row.id).map((d) => t.rowById.get(d.dependsOn)).filter(Boolean);
  return (
    <div className="space-y-2.5">
      <div>
        <div className="flex items-start gap-2">
          <IconTask className="mt-0.5 w-4 h-4 shrink-0" style={{ color: css(colour) }} />
          <span className="flex-1 font-semibold text-sm leading-snug">{row.title}</span>
        </div>
        <div className="ml-[18px] text-fg-muted">{[projectName, areaName].filter(Boolean).join(" · ")}</div>
      </div>
      <div className="space-y-1">
        <TipRow label="Status">{row.status === "in_progress" ? <span className="font-semibold text-primary">In progress</span> : "Not started"}</TipRow>
        <TipRow label="Likely">
          {row.hours > 0 ? (
            <>
              {shortDate(row.startDay)} → <span className="font-semibold">{weekdayDate(row.endDay)}</span> · ~{formatHours(row.hours)}
            </>
          ) : (
            <span className="text-warning">No time estimate yet</span>
          )}
        </TipRow>
        <DateVerdict endDay={row.hours > 0 ? row.endDay : null} dates={dates} />
        {waits.length ? (
          <TipRow label="Waits on">
            {waits.map((w) => (
              <span key={w.id} className="block">
                {w.title}
              </span>
            ))}
          </TipRow>
        ) : null}
      </div>
      {row.critical && row.hours > 0 ? <p className="pt-2 border-t border-edge font-semibold text-danger">Holds up the end: a delay here moves the finish.</p> : null}
    </div>
  );
}

function AreaTip({ group, span, pct, swatch, dates }) {
  return (
    <div className="space-y-2.5">
      <div className="flex items-center gap-2">
        <IconArea className="w-4 h-4 shrink-0" style={{ color: swatch }} />
        <span className="flex-1 font-semibold text-sm">{group.name}</span>
        {pct != null ? <span className="font-semibold tabular-nums">{pct}%</span> : null}
      </div>
      <div className="space-y-1">
        <TipRow label="Likely">{span ? <span className="font-semibold">{weekdayDate(span.endDay)}</span> : "No time estimates yet"}</TipRow>
        <DateVerdict endDay={span?.endDay} dates={dates} />
        {group.hours > 0 ? <TipRow label="Work left">~{formatHours(group.hours)} · {plural(group.open, "open task")}</TipRow> : null}
      </div>
    </div>
  );
}

/* ── the chart ─────────────────────────────────────── */

export default function PlanGantt({ t, zoom, lines = "always", areaExtras = null }) {
  const [measure, outer] = useWidth();
  const [tip, tipHost] = useHoverTip();
  const [hot, setHot] = useState(null); // the row pointed at ("hover" lines)
  const narrow = outer > 0 && outer < 640;
  const labelW = LABEL[narrow ? 0 : 1];
  const room = Math.max(0, outer - labelW);

  /* scale: from the start of this week, so today has a line */
  const weekStart = getWeekStartOf(`${t.today}T12:00:00`);
  const shift = daysBetween(weekStart, t.today);
  const want = ZOOM_DW[zoom] || ZOOM_DW.weeks;
  const need = shift + Math.max(t.daysOfWork, zoom === "months" ? 120 : 14) + Math.ceil(AFTER / want);
  const days = Math.max(need, room ? Math.floor(room / want) : 0);
  const dw = Math.max(want, room ? room / days : want);
  const width = days * dw;
  const xOf = (offset) => (offset + shift) * dw;
  const todayX = shift * dw;
  const cols = Array.from({ length: days }, (_, i) => {
    const day = addDays(weekStart, i);
    const d = new Date(`${day}T12:00:00`);
    return { i, day, weekday: d.getDay(), date: d.getDate(), month: d.getMonth(), weekStart: getWeekStartOf(`${day}T12:00:00`) === day };
  });
  const segments = (starts) => starts.map((c, n) => ({ ...c, left: c.i * dw, width: ((starts[n + 1]?.i ?? days) - c.i) * dw }));
  const months = segments(cols.filter((c) => c.i === 0 || c.date === 1));
  const years = segments(cols.filter((c) => c.i === 0 || (c.date === 1 && c.month === 0)));

  /* colours */
  const areaBase = (id) => hslOf(AREA_HEX[t.groupColor(id)] || AREA_HEX.blue);
  const shadeOf = new Map();
  const projectName = new Map();
  for (const group of t.groups) {
    const mine = t.projectsAll.filter((p) => p.business === group.id);
    mine.forEach((p, i) => shadeOf.set(p.id, shade(areaBase(group.id), i, mine.length)));
  }
  for (const p of t.projectsAll) projectName.set(p.id, p.name);
  const colourOfBlock = (block) => (block.loose ? looseOf(areaBase(block.business)) : shadeOf.get(block.id) || areaBase(block.business));
  const colourOfRow = (row) => shadeOf.get(row.project) || looseOf(areaBase(row.business));

  /* rows, with their y, so the lines know where to go */
  const rows = [];
  let y = 0;
  for (const group of t.groups) {
    const { blocks, single } = t.blocksOf(group.id);
    const spans = [
      ...blocks.map((b) => b.span).filter(Boolean),
      ...single.filter((r) => r.hours > 0).map((r) => ({ start: r.startOffset, end: r.endOffset, endDay: r.endDay })),
    ];
    // The area's own bars decide its dates (its last bar's end is its "likely").
    const last = spans.reduce((x, s) => (!x || s.end > x.end ? s : x), null);
    const span = last ? { start: Math.min(...spans.map((s) => s.start)), end: last.end, endDay: last.endDay } : null;
    const counted = blocks.filter((b) => b.progress?.total);
    const pct = counted.length ? pctOf({ done: counted.reduce((s, b) => s + b.progress.done, 0), total: counted.reduce((s, b) => s + b.progress.total, 0) }) : null;
    rows.push({ kind: "area", key: `a-${group.id}`, group, span, pct, y, h: ROWS.area });
    y += ROWS.area;
    if (t.collapsed[group.id]) continue;
    let parent = null;
    for (const { block, row } of t.entriesOf(group.id)) {
      if (block) {
        parent = { kind: "project", key: `p-${block.id}`, block: { ...block, business: group.id }, group, y, h: ROWS.project };
        rows.push(parent);
        y += ROWS.project;
      } else {
        const inBlock = parent && parent.block.open && parent.block.rows.includes(row);
        rows.push({ kind: "task", key: row.id, row, group, y, h: ROWS.task, nested: inBlock });
        y += ROWS.task;
      }
    }
  }
  const height = y;

  /* where each item is drawn: its own row, else its (folded) project's */
  const at = new Map();
  for (const r of rows) {
    if (r.kind === "task" && r.row.hours > 0) {
      at.set(r.row.id, { x1: xOf(r.row.startOffset), x2: xOf(r.row.endOffset), y: r.y + r.h / 2, key: r.key, critical: r.row.critical, colour: colourOfRow(r.row) });
    }
  }
  for (const r of rows) {
    if (r.kind !== "project" || !r.block.span) continue;
    const box = { x1: xOf(r.block.span.start), x2: xOf(r.block.span.end), y: r.y + r.h / 2, key: r.key, colour: colourOfBlock(r.block) };
    for (const row of r.block.rows) if (!at.has(row.id) && row.hours > 0) at.set(row.id, box);
  }
  const links = [];
  const seen = new Set();
  for (const dep of t.dependencies) {
    const a = at.get(dep.dependsOn);
    const b = at.get(dep.item);
    if (!a || !b || a.key === b.key) continue;
    const id = `${a.key}>${b.key}`;
    if (seen.has(id)) continue;
    seen.add(id);
    // The lines run behind the bars, so they can start and end inside them.
    const space = b.x1 - a.x2;
    const head = lines === "hover" ? -1 : 3; // a lit line's arrowhead stops at the bar
    const d = space >= 14 ? elbow(a.x2 - 2, a.y, a.x2 + 7, b.y, b.x1 + head) : drop(Math.max(a.x1 + 4, b.x1 - 8), a.y, b.y, b.x1 + head);
    links.push({ id, d, from: a.key, to: b.key, critical: Boolean(a.critical && b.critical), colour: a.colour });
  }
  // "hover": the chain through the row pointed at, both ways.
  const chain = new Set();
  if (lines === "hover" && hot) {
    const walk = (key, dir) => {
      for (const l of links) {
        const next = dir > 0 ? (l.from === key ? l.to : null) : l.to === key ? l.from : null;
        if (next && !chain.has(l.id)) {
          chain.add(l.id);
          walk(next, dir);
        }
      }
    };
    walk(hot, 1);
    walk(hot, -1);
  }
  const strokeOf = (l) => {
    if (lines === "hover") {
      if (chain.has(l.id)) return { stroke: l.critical ? "rgb(239 68 68)" : css(l.colour), width: 2, marker: l.critical ? "m-red" : `m-${Math.round(l.colour.h)}-${Math.round(l.colour.l)}` };
      return { stroke: "currentColor", width: 1, dash: "3 3", opacity: hot ? 0.12 : 0.35 };
    }
    return { stroke: l.critical ? "rgb(239 68 68 / 0.6)" : "currentColor", width: 1.25, opacity: l.critical ? 1 : 0.4 };
  };
  const markers = new Map();
  for (const l of links) {
    const s = strokeOf(l);
    if (s.marker && !markers.has(s.marker)) markers.set(s.marker, s.marker === "m-red" ? "rgb(239 68 68)" : css(l.colour));
  }

  // A row's hover card, and ("hover" lines) the chain it lights up.
  const hover = (key, render) => {
    const card = tip(render);
    return {
      ...card,
      onMouseEnter: (e) => {
        card.onMouseEnter(e);
        if (lines === "hover") setHot(key);
      },
      onMouseLeave: () => {
        card.onMouseLeave();
        if (lines === "hover") setHot(null);
      },
    };
  };

  /* ── drawing ── */
  const header = (
    <div className="flex sticky top-0 z-20 bg-surface border-b border-edge" style={{ height: 46 }}>
      <div className="sticky left-0 z-30 shrink-0 bg-surface border-r border-edge flex items-end px-3 pb-1.5 text-xs font-semibold text-fg-muted" style={{ width: labelW }}>
        {!narrow ? (
          <span className="flex w-full">
            <span className="flex-1">Name</span>
            <span className="w-14 text-right">Hours</span>
          </span>
        ) : null}
      </div>
      <div className="relative" style={{ width }}>
        {(zoom === "months" ? years : months).map((m) => (
          <div
            key={m.i}
            className={`absolute top-0 h-[22px] pt-1 pl-2 overflow-hidden whitespace-nowrap text-xs font-semibold text-fg ${m.i ? "border-l border-edge" : ""}`}
            style={{ left: m.left, width: m.width }}
          >
            {zoom === "months"
              ? new Date(`${m.day}T12:00:00`).getFullYear()
              : new Date(`${m.day}T12:00:00`).toLocaleDateString(undefined, m.width >= 110 ? { month: "long", year: "numeric" } : { month: "short" })}
          </div>
        ))}
        <div className="absolute inset-x-0 bottom-0 h-[24px] border-t border-edge/60">
          {zoom === "days"
            ? cols
                .filter((c) => dw >= 20 || c.weekStart)
                .map((c) => (
                  <span key={c.i} className="absolute top-0.5 flex justify-center text-[11px] tabular-nums" style={{ left: c.i * dw, width: Math.max(dw, 22) }}>
                    <span
                      className={`min-w-5 h-5 px-0.5 rounded-full inline-flex items-center justify-center ${
                        c.i === shift ? "bg-primary text-primary-fg font-bold" : t.working.has(c.weekday) ? "text-fg-muted" : "text-fg-subtle/60"
                      }`}
                    >
                      {c.date}
                    </span>
                  </span>
                ))
            : zoom === "weeks"
              ? cols
                  .filter((c) => c.weekStart)
                  .map((c) => (
                    <span key={c.i} className={`absolute top-1 pl-1.5 text-[11px] tabular-nums whitespace-nowrap ${c.i === 0 ? "text-primary font-semibold" : "text-fg-muted"}`} style={{ left: c.i * dw }}>
                      {c.date}
                    </span>
                  ))
              : months.map((m) => (
                  <span key={m.i} className="absolute top-1 pl-1.5 text-[11px] text-fg-muted whitespace-nowrap overflow-hidden" style={{ left: m.left, width: m.width }}>
                    {m.width >= 26 ? new Date(`${m.day}T12:00:00`).toLocaleDateString(undefined, { month: "short" }) : null}
                  </span>
                ))}
        </div>
      </div>
    </div>
  );

  const grid = (
    <div className="absolute inset-y-0 pointer-events-none" style={{ left: labelW, width }} aria-hidden="true">
      {zoom !== "months" && dw >= 8
        ? cols.filter((c) => !t.working.has(c.weekday)).map((c) => <div key={`o${c.i}`} className="absolute inset-y-0 bg-surface-2/60" style={{ left: c.i * dw, width: dw }} />)
        : null}
      {zoom !== "months" ? cols.filter((c) => c.weekStart && c.date !== 1).map((c) => <div key={`w${c.i}`} className="absolute inset-y-0 border-l border-edge/40" style={{ left: c.i * dw }} />) : null}
      {months.filter((m) => m.i).map((m) => <div key={`m${m.i}`} className="absolute inset-y-0 border-l border-edge" style={{ left: m.left }} />)}
      <div className="absolute inset-y-0 w-0.5 bg-primary/70" style={{ left: todayX }} />
    </div>
  );

  // Behind the bars (z-1; bars are z-2), above the rows' own backgrounds.
  const lineLayer = (
    <svg className="absolute top-0 z-[1] pointer-events-none overflow-visible text-fg" style={{ left: labelW, width, height }} aria-hidden="true">
      <defs>
        {[...markers].map(([id, fill]) => (
          <marker key={id} id={id} viewBox="0 0 6 6" refX="5" refY="3" markerWidth="4" markerHeight="4" orient="auto">
            <path d="M0,0 L6,3 L0,6 z" fill={fill} />
          </marker>
        ))}
      </defs>
      {links.map((l) => {
        const s = strokeOf(l);
        return (
          <path
            key={l.id}
            d={l.d}
            fill="none"
            stroke={s.stroke}
            strokeWidth={s.width}
            strokeDasharray={s.dash}
            strokeLinecap="round"
            opacity={s.opacity}
            markerEnd={s.marker ? `url(#${s.marker})` : undefined}
          />
        );
      })}
    </svg>
  );

  const shared = { t, narrow, labelW, xOf, hover, labelCell: "sticky left-0 z-10 shrink-0 flex items-center bg-surface border-r border-edge" };

  return (
    <div ref={measure} className="overflow-x-auto" data-testid="gantt">
      <div className="relative" style={{ width: labelW + width }}>
        {header}
        <div className="relative" style={{ height }}>
          {grid}
          {lineLayer}
          {rows.map((r) => {
            if (r.kind === "area") return <AreaRow key={r.key} r={r} {...shared} base={areaBase(r.group.id)} extras={areaExtras} />;
            if (r.kind === "project") return <ProjectRow key={r.key} r={r} {...shared} colour={colourOfBlock(r.block)} />;
            return <TaskRowBar key={r.key} r={r} {...shared} colour={colourOfRow(r.row)} projectName={r.row.project ? projectName.get(r.row.project) : null} />;
          })}
        </div>
      </div>
      <Legend lines={lines} anyLinks={links.length > 0} anyCritical={links.some((l) => l.critical)} />
      {tipHost}
    </div>
  );
}

/* ── rows ──────────────────────────────────────────── */

function AreaRow({ r, t, narrow, labelW, labelCell, xOf, hover, base, extras }) {
  const { group, span, pct } = r;
  const closed = t.collapsed[group.id];
  const dates = t.groupDates(group.id);
  const over = overBy(span?.endDay, dates);
  const card = hover(r.key, () => <AreaTip group={group} span={span} pct={pct} swatch={css(base)} dates={dates} />);
  // The bar runs from its first project's start to its last one's end,
  // filled to the share done; the % sits inside its end when it fits.
  const start = span ? xOf(span.start) : 0;
  const end = span ? Math.max(xOf(span.end), start + 6) : 0;
  const pillInside = end - start >= 48;
  const tint = css(base, 0.18);
  return (
    <div className="group relative flex border-b border-edge" style={{ height: r.h }}>
      <span className="absolute inset-0 pointer-events-none" style={{ background: tint }} aria-hidden="true" />
      <button
        type="button"
        onClick={() => t.toggleGroup(group.id)}
        aria-expanded={!closed}
        className={`${labelCell} gap-2 pl-3 pr-2 text-left hover:bg-surface-hover`}
        style={{ width: labelW }}
        {...card}
      >
        {/* Opaque under its tint, so the chart never shows through when it scrolls. */}
        <span className="absolute inset-0 pointer-events-none" style={{ background: tint }} aria-hidden="true" />
        <span className="absolute left-0 inset-y-1 w-1 rounded-r" style={{ background: css(base) }} aria-hidden="true" />
        <Chevron open={!closed} />
        <IconArea className="relative w-4 h-4 shrink-0" style={{ color: css(base) }} />
        <span className="relative flex-1 min-w-0 block truncate text-sm font-semibold text-fg">{group.name}</span>
        {!narrow ? <span className="relative w-14 text-right text-xs text-fg-muted tabular-nums">{group.hours > 0 ? formatHours(group.hours) : ""}</span> : null}
      </button>
      <div className="relative flex-1" {...card}>
        {span ? (
          // An opaque backing, so the lines behind stay behind the light part too.
          <span className="absolute z-[2] top-1/2 -translate-y-1/2 h-5 rounded-full overflow-hidden bg-surface pointer-events-none" style={{ left: start, width: end - start }} aria-hidden="true">
            <span className="absolute inset-0" style={{ background: css(base, 0.3) }} />
            {pct ? <span className="absolute inset-y-0 left-0" style={{ width: `${pct}%`, background: css(base, 0.75) }} /> : null}
          </span>
        ) : null}
        {span && pct != null ? (
          <span
            className={`absolute z-[2] top-1/2 -translate-y-1/2 px-1.5 py-px rounded-full text-[11px] font-semibold tabular-nums pointer-events-none ${pillInside ? "-translate-x-full" : ""}`}
            style={
              pillInside
                ? { left: end - 2, background: css({ ...base, l: Math.max(12, base.l - 30) }, 0.85), color: css({ ...base, l: Math.min(90, base.l + 30) }) }
                : { left: end + 4, background: css(base, 0.3), color: css({ ...base, l: Math.min(85, base.l + 25) }) }
            }
          >
            {pct}%
          </span>
        ) : null}
        {dates ? <Diamond x={xOf(daysBetween(t.today, dates.end) + 1)} late={over > 0} /> : null}
        {extras ? (
          <span className="absolute z-[3] top-1/2 -translate-y-1/2" style={{ left: span ? end + (pillInside || pct == null ? 10 : 52) : 8 }}>
            {extras(group)}
          </span>
        ) : null}
      </div>
    </div>
  );
}

function ProjectRow({ r, t, narrow, labelW, labelCell, xOf, hover, colour }) {
  const { block } = r;
  const { span } = block;
  const pct = pctOf(block.progress);
  const x1 = span ? xOf(span.start) : 0;
  const x2 = span ? xOf(span.end) : 0;
  const over = overBy(span?.endDay, block.dates);
  const said = block.dates ? xOf(daysBetween(t.today, block.dates.end) + 1) : null;
  const end = Math.max(x2, x1 + 6);
  // The percentage after the bar, past a diamond sitting right at its end.
  const after = said != null && said > end - 8 && said < end + 40 ? said + 10 : end + 2;
  const toggle = () => block.rows.length && t.toggleBlock(block);
  const opener = t.openerOfBlock?.(block, r.group) || null;
  const card = hover(r.key, () => <ProjectTip block={block} colour={colour} areaName={r.group.name} />);
  return (
    <div className="relative flex border-b border-edge/60 hover:bg-surface-hover group" style={{ height: r.h }}>
      <div className={`${labelCell} group-hover:bg-surface-hover pr-2 pl-2.5 md:pl-4`} style={{ width: labelW }}>
        <button
          type="button"
          onClick={toggle}
          disabled={!block.rows.length}
          aria-expanded={block.open}
          aria-label={`${block.open ? "Fold" : "Show"} the tasks of ${block.name}`}
          className="shrink-0 self-stretch flex items-center px-1.5 rounded hover:bg-surface-2 disabled:hover:bg-transparent"
        >
          <Chevron open={block.open} hidden={!block.rows.length} />
        </button>
        <button
          type="button"
          onClick={opener || toggle}
          aria-label={opener ? `Open ${block.name}` : undefined}
          className="flex-1 min-w-0 self-stretch flex items-center gap-1.5 text-left"
          {...card}
        >
          <IconProject className="w-4 h-4 shrink-0" style={{ color: css(colour) }} />
          <span className={`flex-1 min-w-0 line-clamp-2 leading-[1.2] text-[13px] ${block.loose ? "text-fg-muted" : "font-medium text-fg"} ${opener ? "group-hover:underline decoration-fg-subtle underline-offset-2" : ""}`}>
            {block.name}
          </span>
          {!narrow ? <span className="w-14 shrink-0 text-right text-xs text-fg-muted tabular-nums">{block.hours > 0 ? formatHours(block.hours) : ""}</span> : null}
        </button>
      </div>
      <button type="button" tabIndex={-1} aria-hidden="true" onClick={opener || toggle} className="relative flex-1 cursor-pointer">
        {span ? (
          <>
            {/* An opaque backing, so the lines behind stay behind the light part too. */}
            <span {...card} className="absolute z-[2] top-1/2 -translate-y-1/2 h-4 rounded overflow-hidden bg-surface" style={{ left: x1, width: Math.max(6, x2 - x1) }}>
              <span className="absolute inset-0" style={{ background: css(colour, 0.35) }} />
              {pct ? <span className="absolute inset-y-0 left-0" style={{ width: `${pct}%`, background: css(colour) }} /> : null}
            </span>
            {pct != null ? (
              <span className="absolute z-[2] top-1/2 -translate-y-1/2 pl-2 text-xs font-semibold text-fg-muted tabular-nums pointer-events-none" style={{ left: after }}>
                {pct}%
              </span>
            ) : null}
          </>
        ) : (
          <span className="absolute top-1/2 -translate-y-1/2 left-2 text-[11px] text-fg-subtle">No times yet</span>
        )}
        {block.dates ? <Diamond x={said} late={over > 0} /> : null}
      </button>
    </div>
  );
}

function TaskRowBar({ r, t, narrow, labelW, labelCell, xOf, hover, colour, projectName }) {
  const { row } = r;
  const dates = t.datesOfRow(row);
  const x1 = xOf(row.startOffset);
  const x2 = xOf(row.endOffset);
  const timed = row.hours > 0;
  const opener = t.openerOfRow?.(row) || null;
  // A task opens its project's window; an old checklist item its page.
  const Cell = opener ? "button" : Link;
  const go = opener ? { type: "button", onClick: opener } : { href: t.rowHref(row) };
  const card = hover(r.key, () => <TaskTip row={row} colour={colour} t={t} projectName={projectName} areaName={r.group.name} />);
  return (
    <div className="relative flex border-b border-edge/40 hover:bg-surface-hover group" style={{ height: r.h }}>
      <Cell {...go} className={`${labelCell} group-hover:bg-surface-hover gap-2 pr-2 text-left ${r.nested ? "pl-9 md:pl-12" : "pl-4 md:pl-6"}`} style={{ width: labelW }} {...card}>
        <IconTask className="w-3.5 h-3.5 shrink-0" style={{ color: css(colour) }} />
        <span className="flex-1 min-w-0 line-clamp-2 leading-[1.2] text-xs text-fg">{row.title}</span>
        {!narrow ? (
          <span className={`w-14 shrink-0 text-right text-xs tabular-nums ${timed ? "text-fg-muted" : "text-warning"}`}>{timed ? formatHours(row.hours) : "no time"}</span>
        ) : null}
      </Cell>
      <Cell {...go} tabIndex={-1} aria-hidden="true" className="relative flex-1 cursor-pointer">
        {timed ? (
          <span
            {...card}
            className={`absolute z-[2] top-1/2 -translate-y-1/2 h-3 rounded-sm bg-surface overflow-hidden ${row.status === "in_progress" ? "ring-2 ring-fg/50" : ""}`}
            style={{ left: x1, width: Math.max(4, x2 - x1) }}
          >
            <span className="absolute inset-0" style={{ background: css(colour, 0.85) }} />
          </span>
        ) : !narrow ? (
          <span className="absolute top-1/2 -translate-y-1/2 left-2 text-[11px] text-warning">no time yet</span>
        ) : null}
        {dates ? <Diamond x={xOf(daysBetween(t.today, dates.end) + 1)} late={timed && row.endDay > dates.end} /> : null}
      </Cell>
    </div>
  );
}

function Legend({ lines, anyLinks, anyCritical }) {
  const item = "inline-flex items-center gap-1.5";
  const sample = (colour, opts = {}) => (
    <svg width="22" height="10" aria-hidden="true">
      <path d="M1,2 H8 Q11,2 11,5 Q11,8 14,8 H21" fill="none" stroke={colour} strokeWidth={opts.width || 1.25} strokeDasharray={opts.dash} opacity={opts.opacity} />
    </svg>
  );
  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 px-3 py-2 border-t border-edge text-xs text-fg-muted">
      <span className={item}>
        <span className="w-0.5 h-3 bg-primary/70" aria-hidden="true" /> Today
      </span>
      <span className={item}>
        <span className="w-2 h-2 rotate-45 border-2 border-fg/70" aria-hidden="true" /> Your date
      </span>
      <span className={item}>
        <span className="w-5 h-2.5 rounded-sm bg-fg/25 overflow-hidden" aria-hidden="true">
          <span className="block w-1/2 h-full bg-fg/70" />
        </span>
        Done so far
      </span>
      {anyLinks ? (
        <span className={item}>
          {lines === "hover" ? sample("currentColor", { dash: "3 3", opacity: 0.6 }) : sample("currentColor", { opacity: 0.6 })}
          {lines === "hover" ? "Waits on (point at a bar)" : "Waits on"}
        </span>
      ) : null}
      {anyCritical ? (
        <span className={`${item} text-danger`}>
          {sample("rgb(239 68 68)", { opacity: 0.8 })}
          Holds up the end
        </span>
      ) : null}
    </div>
  );
}
