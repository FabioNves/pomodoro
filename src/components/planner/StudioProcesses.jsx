"use client";

// Movez-Studio processes on the area page: the area's runs, where each one is
// and who it waits for, each opening the run in Studio, plus "Open in Studio"
// (My work there). A person's step that waits for you can be ticked here
// (Done → POST /api/studio/processes/done, which Studio checks). A project
// that follows a run gets one line saying so. Processes are written and run
// in Studio, never here.
//
// The runs come from Studio's status feed (orgs[].processes) through
// src/lib/business/studioProcesses.js, for an area linked to a Studio org.

import React, { useState } from "react";
import { apiJson } from "@/lib/plannerApi";
import { processesOf, runOfProject, waitsForYou } from "@/lib/business/studioProcesses";

/** A step this account can tick here: a person's step under way that waits for it. */
export const canTick = (run) => waitsForYou(run) && Boolean(run?.stepId);

/** Ticks the run's step under way in Studio; throws with Studio's reason. */
export function markStepDone(run) {
  return apiJson("/api/studio/processes/done", { method: "POST", body: JSON.stringify({ runId: run.id, stepId: run.stepId }) });
}

/** Done for one run: busy while asking, the error under it, then onDone() (reload the Studio status). */
export function useTickStep(onDone) {
  const [busy, setBusy] = useState(null);
  const [error, setError] = useState({});
  const tick = async (run) => {
    if (busy) return;
    setBusy(run.id);
    setError((e) => ({ ...e, [run.id]: "" }));
    try {
      await markStepDone(run);
      await onDone?.();
    } catch (e) {
      setError((all) => ({ ...all, [run.id]: e?.message || "Could not mark it done." }));
    } finally {
      setBusy(null);
    }
  };
  return { tick, busy, error };
}

const HEALTH = {
  "on-time": { label: "On time", cls: "bg-success-soft text-success" },
  "at-risk": { label: "At risk", cls: "bg-warning-soft text-warning" },
  late: { label: "Late", cls: "bg-danger-soft text-danger" },
};

export function IconProcess({ className = "w-3.5 h-3.5" }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden="true">
      <rect x="3" y="3.5" width="7" height="6" rx="1.6" />
      <rect x="14" y="14.5" width="7" height="6" rx="1.6" />
      <path d="M6.5 9.5v3a2 2 0 0 0 2 2H14" />
    </svg>
  );
}

function IconPerson({ className = "w-3 h-3" }) {
  return (
    <svg viewBox="0 0 24 24" fill="currentColor" className={className} aria-hidden="true">
      <circle cx="12" cy="7.5" r="4" />
      <path d="M4 21c0-4.4 3.6-7.5 8-7.5s8 3.1 8 7.5z" />
    </svg>
  );
}

function IconOut({ className = "w-3 h-3" }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden="true">
      <path d="M14 4h6v6M20 4l-9 9M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5" />
    </svg>
  );
}

/** The processes of the area's linked Studio org (null when it has none). */
export function useStudioProcesses(_area, org) {
  return React.useMemo(() => processesOf(org), [org]);
}

const waitWord = (run) => (run.state === "running" ? "Running" : run.state === "sent-back" ? `Sent back · ${run.mine ? "you" : run.waitsFor || "someone"}` : run.mine ? "Waits for you" : `Waits for ${run.waitsFor || "someone"}`);

function RunRow({ run, href, tick }) {
  const health = HEALTH[run.health] || HEALTH["on-time"];
  const mine = waitsForYou(run);
  const link = (
    <a
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      aria-label={`${run.code} ${run.title}: step ${run.step} of ${run.steps}, ${run.stepName}. ${waitWord(run)}. ${health.label}. Opens in Movez-Studio.`}
      className="group grid grid-cols-[minmax(0,1fr)_auto] sm:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)_auto] items-center gap-x-3 gap-y-1 rounded-lg px-2 py-1.5 hover:bg-surface-hover"
    >
      <span className="flex items-center gap-2 min-w-0">
        <span className="shrink-0 rounded-md border border-edge bg-surface-2 px-1.5 py-px text-[10.5px] font-semibold text-fg-muted tabular-nums">{run.code}</span>
        <span className="truncate text-sm font-medium text-fg">{run.title}</span>
      </span>
      <span className={`sm:order-last shrink-0 rounded-full px-2 py-px text-[11px] font-semibold ${health.cls}`}>{health.label}</span>
      <span className="col-span-2 sm:col-span-1 flex items-center gap-2 min-w-0 text-[11px] text-fg-muted">
        <span className="w-12 h-1.5 rounded-full bg-surface-2 overflow-hidden shrink-0" aria-hidden="true">
          <span className="block h-full bg-primary" style={{ width: `${Math.round(((run.step - 1) / run.steps) * 100)}%` }} />
        </span>
        <span className="tabular-nums shrink-0">
          {run.step}/{run.steps}
        </span>
        <span className="truncate">{run.stepName}</span>
        <span className={`inline-flex items-center gap-1 shrink-0 ${mine ? "text-warning font-semibold" : ""}`}>
          {run.state === "running" ? null : <IconPerson />}
          {waitWord(run)}
        </span>
      </span>
    </a>
  );
  if (!tick || !canTick(run)) return link;
  return (
    <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-2">
      {link}
      <button
        type="button"
        onClick={() => tick.tick(run)}
        disabled={tick.busy === run.id}
        aria-label={`Mark "${run.stepName}" done in Movez-Studio`}
        className="shrink-0 rounded-lg border border-edge bg-surface-2 px-2.5 py-1 text-xs font-semibold text-fg hover:bg-surface-hover disabled:opacity-50"
      >
        {tick.busy === run.id ? "…" : "Done"}
      </button>
      {tick.error[run.id] ? <p className="col-span-2 px-2 text-[11px] text-danger" role="alert">{tick.error[run.id]}</p> : null}
    </div>
  );
}

const SHOWN = 3;

/** The area header's Processes block: a summary line, then a row per run (a few, then "+N more"). */
export function ProcessesStrip({ processes, onChanged }) {
  const tick = useTickStep(onChanged);
  if (!processes?.runs.length) return null;
  const { runs, running, waitingForYou, links } = processes;
  return (
    <div className="border-t border-edge px-2 sm:px-2.5 py-1.5" data-testid="area-processes">
      <div className="flex items-center gap-2 px-1.5 py-1 min-w-0 text-xs">
        <IconProcess className="w-3.5 h-3.5 text-primary shrink-0" />
        <span className="font-semibold text-fg shrink-0">Processes</span>
        <span className="text-fg-muted truncate">
          · {running} running
          {waitingForYou ? <span className="text-warning font-semibold"> · {waitingForYou} wait{waitingForYou === 1 ? "s" : ""} for you</span> : null}
        </span>
        <span className="flex-1" />
        <a
          href={links.myWork}
          target="_blank"
          rel="noopener noreferrer"
          aria-label="Open my work in Movez-Studio"
          className="inline-flex items-center gap-1 shrink-0 whitespace-nowrap font-medium text-primary hover:underline p-1 -m-1"
        >
          <IconOut className="w-3.5 h-3.5 sm:w-3 sm:h-3" />
          {/* Phones: the icon alone, so the summary keeps its room. */}
          <span className="hidden sm:inline">Open in Studio</span>
        </a>
      </div>
      <div className="grid">
        {runs.slice(0, SHOWN).map((run) => (
          <RunRow key={run.id} run={run} href={links.run(run.id)} tick={tick} />
        ))}
      </div>
      {runs.length > SHOWN ? (
        <a href={links.runs} target="_blank" rel="noopener noreferrer" className="block px-2 pt-0.5 text-[11px] text-fg-muted hover:text-fg">
          +{runs.length - SHOWN} more in Studio
        </a>
      ) : null}
    </div>
  );
}

/** One line on a project that follows a Studio process: "Follows MKT-03 · step 3 of 6". */
export function ProcessBadge({ processes, project }) {
  const run = runOfProject(processes, project);
  if (!run) return null;
  const mine = waitsForYou(run);
  return (
    <a
      href={processes.links.run(run.id)}
      target="_blank"
      rel="noopener noreferrer"
      className="mt-1.5 inline-flex max-w-full items-center gap-1.5 rounded-full border border-edge bg-surface-2 px-2 py-0.5 text-[11px] text-fg-muted hover:text-fg hover:border-edge-strong"
    >
      <IconProcess className="w-3 h-3 text-primary shrink-0" />
      <span className="truncate">
        Follows {run.code} · step {run.step} of {run.steps}
        {mine ? <span className="text-warning font-semibold"> · waits for you</span> : null}
      </span>
    </a>
  );
}
