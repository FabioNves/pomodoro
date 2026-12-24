"use client";

// "Waits for you in Studio" on the dashboard: the movez-studio process steps
// that wait for this account right now, across its Studio organizations,
// repeating checks first (e.g. "Check Runs" of Daily news stories). Each row
// opens where the step is done (the step's page, else the run in Studio) and
// ticks it with Done, which Studio checks and records. Nothing is stored here;
// the list comes from the status feed (useStudioOrgs), and the card is not
// drawn at all when nothing waits or Studio is not connected.

import React, { useMemo } from "react";
import { useStudioOrgs } from "@/components/planner/StudioAreaLink";
import { IconProcess, canTick, useTickStep } from "@/components/planner/StudioProcesses";

const IconOut = () => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" className="w-3 h-3" aria-hidden="true">
    <path d="M14 4h6v6M20 4l-9 9M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5" />
  </svg>
);
const IconRepeat = () => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="w-3.5 h-3.5" aria-hidden="true">
    <path d="M17 2l4 4-4 4" />
    <path d="M3 11V9a3 3 0 0 1 3-3h15" />
    <path d="M7 22l-4-4 4-4" />
    <path d="M21 13v2a3 3 0 0 1-3 3H3" />
  </svg>
);

const dueWord = (due) => {
  if (!due) return "";
  const d = new Date(`${String(due).slice(0, 10)}T12:00:00`);
  if (Number.isNaN(d.getTime())) return "";
  const today = new Date();
  today.setHours(12, 0, 0, 0);
  const diff = Math.round((d - today) / 86400000);
  if (diff < 0) return `${-diff} day${diff === -1 ? "" : "s"} late`;
  if (diff === 0) return "Due today";
  if (diff === 1) return "Due tomorrow";
  return `Due ${d.toLocaleDateString(undefined, { day: "numeric", month: "short" })}`;
};

export default function StudioWaiting() {
  const studio = useStudioOrgs();
  const tick = useTickStep(studio.reload);
  const rows = useMemo(() => {
    if (!studio.connected) return [];
    return (studio.orgs || [])
      .flatMap((org) => (org.processes || []).filter(canTick).map((run) => ({ run, org })))
      .sort((a, b) => Number(b.run.check) - Number(a.run.check) || String(a.run.due || "").localeCompare(String(b.run.due || "")));
  }, [studio.connected, studio.orgs]);
  if (!rows.length) return null;

  return (
    <section aria-label="Waits for you in Studio" className="rounded-2xl border border-edge bg-surface p-3 sm:p-4" data-testid="studio-waiting">
      <h2 className="flex items-center gap-2 text-sm font-semibold text-fg">
        <IconProcess className="w-4 h-4 text-primary" />
        Waits for you in Studio
        <span className="rounded-full bg-warning-soft px-2 py-px text-[11px] font-semibold text-warning tabular-nums">{rows.length}</span>
      </h2>
      <ul className="mt-2 grid gap-1.5">
        {rows.map(({ run, org }) => {
          const due = dueWord(run.due), late = /late/.test(due);
          const open = run.where?.href || run.url;
          return (
            <li key={run.id} className="grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-x-3 gap-y-1 rounded-xl border border-edge bg-surface-2 px-3 py-2">
              <span className={`grid place-items-center w-7 h-7 rounded-lg ${run.check ? "bg-primary-soft text-primary" : "bg-surface text-fg-muted"}`}>
                {run.check ? <IconRepeat /> : <IconProcess className="w-3.5 h-3.5" />}
              </span>
              <span className="min-w-0">
                <span className="block truncate text-sm font-medium text-fg">{run.stepName}</span>
                <span className="block truncate text-[11px] text-fg-muted">
                  {run.process} · {org.name}
                  {due ? <span className={late ? "text-danger font-semibold" : ""}> · {due}</span> : null}
                </span>
              </span>
              <span className="flex items-center gap-1.5">
                <a
                  href={open}
                  target="_blank"
                  rel="noopener noreferrer"
                  aria-label={`Open ${run.where?.label || "the run in Movez-Studio"}`}
                  className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-xs font-medium text-primary hover:bg-surface-hover"
                >
                  <IconOut />
                  <span className="hidden sm:inline">Open</span>
                </a>
                <button
                  type="button"
                  onClick={() => tick.tick(run)}
                  disabled={tick.busy === run.id}
                  aria-label={`Mark "${run.stepName}" done in Movez-Studio`}
                  className="rounded-lg bg-primary px-3 py-1 text-xs font-semibold text-primary-fg hover:opacity-90 disabled:opacity-50"
                >
                  {tick.busy === run.id ? "…" : "Done"}
                </button>
              </span>
              {tick.error[run.id] ? <p className="col-span-3 text-[11px] text-danger" role="alert">{tick.error[run.id]}</p> : null}
            </li>
          );
        })}
      </ul>
    </section>
  );
}
