"use client";

// Movez-Studio checks in PomoDRIVE: a person's step in a Studio process that
// comes back on a rhythm (Check Runs, every Monday at 09:30). Three places,
// all read only, all from Studio's status feed (orgs[].checks):
//   - the calendar: a block on each date (StudioCheckBlock), which opens a
//     window with Open in Studio and Done: Done ticks that date's check in
//     Studio, starting its run there when Studio hasn't yet; a date done
//     shows ticked;
//   - the area page: "From Studio", the org's Active processes and each
//     check's next date (StudioRoutinesStrip);
//   - Planner → Routines → Cycles: the area's Studio checks next to its own
//     cycles (StudioCycles), changed in Studio, never here.
// The dates come from the rule (src/lib/business/studioChecks.js).

import React, { useMemo, useState } from "react";
import { apiJson } from "@/lib/plannerApi";
import ModalShell from "@/components/planner/ModalShell";
import { StudioIcon, useStudioOrgs } from "@/components/planner/StudioAreaLink";
import { IconProcess, canTick } from "@/components/planner/StudioProcesses";
import { checksOf, dayLabel, doneTarget, nextOccurrences, repeatWords, timeLabel } from "@/lib/business/studioChecks";

function IconOut({ className = "w-3 h-3" }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden="true">
      <path d="M14 4h6v6M20 4l-9 9M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5" />
    </svg>
  );
}

/** The Studio checks this account sees (all orgs, or one org's): { studio, list }. */
export function useStudioChecks({ orgId = null } = {}) {
  const studio = useStudioOrgs();
  const list = useMemo(() => (studio.connected ? checksOf(studio.orgs, { orgId }) : []), [studio.connected, studio.orgs, orgId]);
  return { studio, list };
}

const whoWords = (check) => (check.mine ? (check.who.length > 1 ? `You and ${check.who.length - 1} more` : "You") : check.who.join(", "));

function IconTick({ className = "w-3 h-3" }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden="true">
      <path d="M5 12.5l4.5 4.5L19 7.5" />
    </svg>
  );
}

/** One occurrence in a window: when, the rhythm, who, Open in Studio, and Done (ticked in Studio). */
export function StudioCheckDialog({ occ, onClose, onDone }) {
  const [busy, setBusy] = useState(false), [error, setError] = useState("");
  if (!occ) return null;
  const { check, org, date, minute } = occ, run = occ.run || occ.open || null;
  const href = check.where?.href || run?.url || check.url;
  const done = async () => {
    setBusy(true);
    setError("");
    try {
      await apiJson("/api/studio/processes/done", { method: "POST", body: JSON.stringify(doneTarget(occ)) });
      await onDone?.();
      onClose();
    } catch (e) {
      setError(e?.message || "Could not mark it done.");
    } finally {
      setBusy(false);
    }
  };
  return (
    <ModalShell open onClose={onClose} size="sm" title={check.stepName} subtitle={`${check.process} · ${org.name}`} bodyClassName="px-5 py-4">
      <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-2 text-sm">
        <dt className="text-fg-muted">When</dt>
        <dd className="text-fg">{dayLabel(date)} · {timeLabel(minute)}</dd>
        <dt className="text-fg-muted">Repeats</dt>
        <dd className="text-fg">{check.words || repeatWords(check.repeat)}</dd>
        <dt className="text-fg-muted">Who</dt>
        <dd className="text-fg">{whoWords(check)}</dd>
        {check.where?.label ? (
          <>
            <dt className="text-fg-muted">Where</dt>
            <dd className="text-fg">{check.where.label}</dd>
          </>
        ) : null}
      </dl>
      {error ? <p className="mt-3 text-xs text-danger" role="alert">{error}</p> : null}
      <div className="mt-4 flex flex-wrap items-center justify-end gap-2">
        <a href={href} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1.5 rounded-lg border border-edge bg-surface-2 px-3 py-1.5 text-sm font-medium text-fg hover:bg-surface-hover">
          <IconOut className="w-3.5 h-3.5" />
          Open in Studio
        </a>
        {occ.done ? (
          <span className="inline-flex items-center gap-1.5 rounded-lg bg-success-soft px-3 py-1.5 text-sm font-semibold text-success">
            <IconTick className="w-3.5 h-3.5" />
            Done
          </span>
        ) : (
          <button type="button" onClick={done} disabled={busy} className="rounded-lg bg-primary px-3 py-1.5 text-sm font-semibold text-primary-fg hover:opacity-90 disabled:opacity-50">
            {busy ? "…" : "Mark done"}
          </button>
        )}
      </div>
    </ModalShell>
  );
}

/** A check on the calendar: dashed, Studio's mark, the step and its process; ticked once done. */
export function StudioCheckBlock({ occ, top, height, onOpen }) {
  const due = Boolean(occ.run && canTick(occ.run));
  const tone = occ.done ? "border-success/50 bg-success-soft/60 text-fg-muted" : due ? "border-warning bg-warning-soft text-fg" : "border-primary/60 bg-primary-soft text-fg";
  return (
    <button
      type="button"
      data-studio-check
      data-done={occ.done ? "" : undefined}
      onMouseDown={(e) => e.stopPropagation()}
      onClick={(e) => {
        e.stopPropagation();
        onOpen(occ);
      }}
      aria-label={`${occ.check.stepName}, ${occ.check.process}, ${timeLabel(occ.minute)}. From Movez-Studio${occ.done ? ", done" : due ? ", waits for you" : ""}.`}
      className={`absolute left-0.5 right-0.5 z-[5] overflow-hidden rounded-md border border-dashed px-1.5 py-0.5 text-left text-[11px] leading-tight shadow-sm ${tone} hover:brightness-105`}
      style={{ top, height }}
    >
      <span className="flex items-center gap-1 font-semibold">
        {occ.done ? <IconTick className="w-3 h-3 shrink-0 text-success" /> : <StudioIcon className="w-3 h-3 shrink-0 text-primary" />}
        <span className={`truncate ${occ.done ? "line-through" : ""}`}>{occ.check.stepName}</span>
      </span>
      {height >= 34 ? <span className="block truncate text-fg-muted">{occ.check.process}</span> : null}
    </button>
  );
}

/** The area page's "From Studio" block: the org's Active processes, and each check with its next date. */
export function StudioRoutinesStrip({ org, onChanged }) {
  const [open, setOpen] = useState(null);
  const list = useMemo(() => checksOf(org ? [org] : []), [org]);
  const next = useMemo(() => nextOccurrences(list), [list]);
  const active = (org?.uses || []).filter((u) => u.starts === "schedule" || u.starts === "event");
  if (!org || (!active.length && !next.length)) return null;
  return (
    <div className="border-t border-edge px-2 sm:px-2.5 py-1.5" data-testid="area-studio-routines">
      <div className="flex items-center gap-2 px-1.5 py-1 min-w-0 text-xs">
        <IconProcess className="w-3.5 h-3.5 text-primary shrink-0" />
        <span className="font-semibold text-fg shrink-0">From Studio</span>
        {active.length ? (
          <span className="flex flex-wrap items-center gap-1.5 min-w-0">
            {active.map((u) => (
              <a key={u.processId} href={u.url} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1.5 rounded-full border border-success/40 bg-success-soft px-2 py-px text-[11px] font-medium text-fg hover:border-success">
                <span className="w-1.5 h-1.5 rounded-full bg-success" aria-hidden="true" />
                {u.name}
                <span className="sr-only">: active, runs by itself</span>
              </a>
            ))}
          </span>
        ) : null}
      </div>
      {next.length ? (
        <div className="grid">
          {next.map((occ) => (
            <button key={occ.key} type="button" onClick={() => setOpen(occ)} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3 rounded-lg px-2 py-1.5 text-left hover:bg-surface-hover">
              <span className="min-w-0">
                <span className="block truncate text-sm font-medium text-fg">{occ.check.stepName}</span>
                <span className="block truncate text-[11px] text-fg-muted">
                  {occ.check.process} · {occ.check.words || repeatWords(occ.check.repeat)}
                </span>
              </span>
              <span className={`shrink-0 text-[11px] tabular-nums ${occ.open && canTick(occ.open) ? "font-semibold text-warning" : "text-fg-muted"}`}>
                {occ.open && canTick(occ.open) ? "Waits for you" : `Next ${dayLabel(occ.date)}`}
              </span>
            </button>
          ))}
        </div>
      ) : null}
      {open ? <StudioCheckDialog occ={open} onClose={() => setOpen(null)} onDone={onChanged} /> : null}
    </div>
  );
}

/** Planner → Routines → Cycles: the area's Studio checks, read only, beside its own cycles. */
export function StudioCycles({ area }) {
  const { studio, list } = useStudioChecks({ orgId: area?.studioOrg || "__none" });
  const next = useMemo(() => nextOccurrences(list), [list]);
  const [open, setOpen] = useState(null);
  if (!area?.studioOrg || !next.length) return null;
  return (
    <section className="mb-5" aria-label="From Movez-Studio" data-testid="studio-cycles">
      <h3 className="mb-2 flex items-center gap-2 text-sm font-semibold text-fg">
        <StudioIcon className="w-4 h-4 text-primary" />
        From Studio
      </h3>
      <div className="grid gap-2">
        {next.map((occ) => (
          <div key={occ.key} className="flex flex-wrap items-center gap-x-4 gap-y-1 rounded-xl border border-dashed border-primary/50 bg-surface px-3 py-2.5">
            <button type="button" onClick={() => setOpen(occ)} className="min-w-0 flex-1 text-left">
              <span className="block truncate text-sm font-medium text-fg">{occ.check.stepName}</span>
              <span className="block truncate text-xs text-fg-muted">
                {occ.check.process} · {occ.check.words || repeatWords(occ.check.repeat)} · {whoWords(occ.check)}
              </span>
            </button>
            {occ.open && canTick(occ.open) ? <span className="text-xs font-semibold text-warning">Waits for you</span> : null}
            <span className="text-xs text-fg-muted tabular-nums">Next {dayLabel(occ.date)} · {timeLabel(occ.minute)}</span>
            <a href={occ.check.url} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 text-xs font-medium text-primary hover:underline">
              <IconOut />
              Change in Studio
            </a>
          </div>
        ))}
      </div>
      {open ? <StudioCheckDialog occ={open} onClose={() => setOpen(null)} onDone={studio.reload} /> : null}
    </section>
  );
}
