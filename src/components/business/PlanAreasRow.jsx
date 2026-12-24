"use client";

/*
 * The Timeline's Areas level, over the chart with every area folded: every area as a card (as many columns as fit,
 * wrapping onto more rows; two to a row on a phone), tinted in its colour
 * like the old overview's cards: name and % done in the header, how far it
 * is along its edge, then its open projects, open tasks and the likely date
 * (amber when that is after the date you set), as icons with their numbers.
 * An area with nothing open says "Everything done". A card opens that
 * area's projects on the chart (PlanApp), an idle one its page; the arrow
 * opens its page. Picked 2026-12-23 over tiles with a ring and a strip.
 */

import React from "react";
import Link from "next/link";
import { shortDate } from "@/lib/business/dates";
import { getProjectColorMeta } from "@/lib/projectColors";
import { IconArea, IconProject, IconTask } from "@/components/areas/AreaIcons";
import { IconProcess } from "@/components/planner/StudioProcesses";
import { waitingForYouIn } from "@/lib/business/studioProcesses";
import { useStudioOrgs } from "@/components/planner/StudioAreaLink";

/**
 * What the row shows per area: { id, name, color, pct, projects, tasks,
 * likely, said, late, idle }, from the Timeline's own data (`plan` from
 * planSchedule, `data` from /api/business/schedule). Every area is listed,
 * in the user's order, when `allAreas` (the Planner projects) is given: the
 * schedule leaves out areas with nothing to plan, and they show as idle.
 */
export function areaSummaries(plan, data, allAreas = null) {
  const planned = new Map((data.businesses || []).filter((g) => g.kind === "area").map((g) => [g.id, g]));
  const studioOrgOf = new Map((allAreas || []).map((a) => [String(a._id), a.studioOrg || null]));
  const list = allAreas
    ? allAreas.map((a) => planned.get(String(a._id)) || { id: String(a._id), name: a.name, color: a.headerColor || null, dates: null })
    : [...planned.values()];
  return list
    .map((g) => {
      const rows = plan.rows.filter((r) => r.business === g.id);
      const projects = (data.projects || []).filter((p) => p.business === g.id && p.status !== "completed");
      const counted = projects.filter((p) => p.progress?.total);
      const total = counted.reduce((s, p) => s + p.progress.total, 0);
      const done = counted.reduce((s, p) => s + p.progress.done, 0);
      const likely = rows.filter((r) => r.hours > 0).reduce((day, r) => (!day || r.endDay > day ? r.endDay : day), null);
      const said = g.dates?.end || null;
      return {
        id: g.id,
        name: g.name,
        color: g.color,
        pct: total ? Math.round((done / total) * 100) : null,
        projects: projects.length,
        tasks: rows.length,
        likely,
        said,
        late: Boolean(likely && said && likely > said),
        idle: !projects.length && !rows.length,
        studioOrg: studioOrgOf.get(g.id) || null,
      };
    });
}

const areaHref = (id) => `/operations?section=areas&view=area&area=${encodeURIComponent(id)}`;

function IconCalendar({ className = "w-3.5 h-3.5" }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden="true">
      <rect x="3.5" y="5" width="17" height="15.5" rx="2.5" />
      <path d="M3.5 10h17M8 3v4M16 3v4" />
    </svg>
  );
}

/** A tick in a circle: an area with nothing left open. */
function IconAllDone({ className = "w-3.5 h-3.5" }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden="true">
      <circle cx="12" cy="12" r="8.5" />
      <path d="m8.3 12.3 2.5 2.5 4.9-5.1" />
    </svg>
  );
}

/** Projects · tasks · likely date, as icons with their numbers (or the empty folder). */
function Facts({ area, tone }) {
  if (area.idle) {
    return (
      <span className="inline-flex items-center gap-1.5 font-medium text-success">
        <IconAllDone className="w-3.5 h-3.5 shrink-0" />
        Everything done
      </span>
    );
  }
  const fact = "inline-flex items-center gap-1 tabular-nums";
  return (
    <>
      <span className={fact}>
        <IconProject className={`w-3.5 h-3.5 shrink-0 ${tone}`} />
        {area.projects}
        <span className="sr-only"> open project{area.projects === 1 ? "" : "s"},</span>
      </span>
      <span className={fact}>
        <IconTask className={`w-3.5 h-3.5 shrink-0 ${tone}`} />
        {area.tasks}
        <span className="sr-only"> open task{area.tasks === 1 ? "" : "s"},</span>
      </span>
      <span className={`${fact} ml-auto ${area.late ? "text-warning font-medium" : ""}`}>
        <IconCalendar className="w-3.5 h-3.5 shrink-0" />
        <span className="sr-only">likely done </span>
        {area.likely ? shortDate(area.likely) : "No times"}
        {area.late ? <span className="sr-only">, after the {shortDate(area.said)} you set</span> : null}
      </span>
    </>
  );
}

function OpenArea({ area, className = "" }) {
  return (
    <Link
      href={areaHref(area.id)}
      onClick={(e) => e.stopPropagation()}
      aria-label={`Open ${area.name}`}
      className={`hidden sm:inline-flex shrink-0 p-1 rounded-md text-fg-subtle hover:text-fg hover:bg-surface/60 ${className}`}
    >
      <svg viewBox="0 0 16 16" className="w-3.5 h-3.5" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d="M6 3.5 10.5 8 6 12.5" />
      </svg>
    </Link>
  );
}

/** A clickable area (a div: it holds the arrow link). */
function Pickable({ area, on, onPick, className, children }) {
  const pick = () => onPick(on ? null : area.id);
  return (
    <div
      role="button"
      tabIndex={0}
      aria-pressed={on}
      aria-label={area.name}
      onClick={pick}
      onKeyDown={(e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          pick();
        }
      }}
      className={`group cursor-pointer transition-[box-shadow,filter] hover:brightness-110 ${on ? "ring-2 ring-primary/70" : ""} ${className}`}
    >
      {children}
    </div>
  );
}

// As many columns as fit, wrapping onto more rows (two to a row on a phone).
const ROW = "grid sm:grid-cols-[repeat(auto-fill,minmax(14rem,1fr))] gap-2 p-0.5";

function Cards({ areas, selected, onPick }) {
  const studio = useStudioOrgs();
  return (
    <div className={`${ROW} grid-cols-2`} data-testid="plan-areas-row">
      {areas.map((a) => {
        const c = getProjectColorMeta(a.color);
        // Studio process steps waiting for you, in the area's linked org.
        const waits = waitingForYouIn(a, studio);
        return (
          <Pickable key={a.id} area={a} on={selected === a.id} onPick={onPick} className={`rounded-xl border bg-surface overflow-hidden ${c.borderClass}`}>
            <div className={`flex items-center gap-2 pl-3 pr-1.5 py-1.5 min-w-0 ${c.headerClass}`}>
              <IconArea className={`w-4 h-4 shrink-0 ${c.textClass}`} />
              <span className="flex-1 min-w-0 truncate text-sm font-semibold text-fg">{a.name}</span>
              {waits ? (
                <span className="inline-flex items-center gap-1 shrink-0 rounded-full bg-warning-soft px-1.5 py-px text-[10.5px] font-semibold text-warning tabular-nums">
                  <IconProcess className="w-3 h-3" />
                  {waits}
                  <span className="sr-only"> Studio step{waits === 1 ? "" : "s"} waiting for you</span>
                  <span aria-hidden="true" className="hidden md:inline">{waits === 1 ? "waits" : "wait"}</span>
                </span>
              ) : null}
              {a.pct != null ? <span className="text-xs font-semibold tabular-nums text-fg">{a.pct}%</span> : null}
              <OpenArea area={a} />
            </div>
            {/* How far it is done, along the header's edge. */}
            <span className="block h-1 bg-surface-2" aria-hidden="true">
              <span className={`block h-full ${c.swatchClass}`} style={{ width: `${a.pct || 0}%` }} />
            </span>
            <div className="flex items-center gap-3 px-3 py-1.5 text-[11px] text-fg-muted whitespace-nowrap">
              <Facts area={a} tone={c.textClass} />
            </div>
          </Pickable>
        );
      })}
    </div>
  );
}

export default function PlanAreasRow({ areas, selected = null, onPick }) {
  if (!areas.length) return null;
  return <Cards areas={areas} selected={selected} onPick={onPick} />;
}
