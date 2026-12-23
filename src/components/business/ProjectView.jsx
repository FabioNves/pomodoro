"use client";

// One project of an area (Business page v2: a Planner milestone, its tasks
// the area's Planner tasks), in the three steps of
// project management from the UE course (planeamento, programação,
// controlo):
//   Plan      the goal, and the work broken into tasks with a time each
//             (by hand or with AI, reviewed before it is added)
//   Schedule  the order, the dates and the critical path, from the whole
//             plan (one person's time is shared across areas), and the
//             chance of making the "done by" date
//   Control   progress against the plan: work done, hours really spent (from
//             the timer), what is under way, and Speed up when the date is
//             at risk
// A quick job has no Schedule step. The step the project is in is worked
// out from its tasks (projectStepOf); any step can be opened. A task opens in
// TaskDialog (the parent's ?task= param).

import React, { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import toast from "react-hot-toast";
import IdeaTasks, { HelpTip, IconSpark } from "@/components/business/IdeaTasks";
import CrashDialog from "@/components/business/CrashDialog";
import { businessApi } from "@/lib/business/client";
import { projectStepOf, expectedHours, formatHours, withLikely, normaliseEstimate, cleanTaskOrder } from "@/lib/business/engine";
import { LIMITS } from "@/lib/business/phases";
import { shortDate, weekdayDate } from "@/lib/business/dates";
import { Segmented } from "@/components/notebook/notebookUi";
import { ActionButton, Panel, ProgressBar, IconBack, IconPlus, inputClass } from "@/components/business/businessUi";

const STEPS = [
  { key: "plan", label: "Plan" },
  { key: "schedule", label: "Schedule" },
  { key: "control", label: "Control" },
];
const KINDS = [
  { value: "project", label: "Project" },
  { value: "quick", label: "Quick job" },
];
const STEP_TONE = {
  plan: "bg-surface-hover text-fg-muted",
  schedule: "bg-primary-soft text-primary",
  control: "bg-warning/10 text-warning",
  done: "bg-success/10 text-success",
};
const pct = (chance) => (chance > 0.995 ? ">99%" : chance < 0.005 ? "<1%" : `${Math.round(chance * 100)}%`);
const chanceTone = (chance) => (chance >= 0.9 ? "text-success" : chance >= 0.5 ? "text-warning" : "text-danger");

/** Where a project is: Plan / Schedule / Control / Done. */
export function StepPill({ step, kind = "project" }) {
  const label = step === "done" ? "Done" : kind === "quick" && step !== "control" ? "Quick job" : STEPS.find((s) => s.key === step)?.label;
  return <span className={`shrink-0 px-2 py-0.5 rounded-full text-[11px] font-semibold ${STEP_TONE[step]}`}>{label}</span>;
}

/** A task of the project in the Plan step: done box, title, likely hours, start. */
function TaskRow({ item, onPatch, onOpen, openIds = null }) {
  // With openIds (Control), only what it still waits on.
  const waitsOn = (item.waitsOn || []).filter((id) => !openIds || openIds.has(id)).length;
  const [likely, setLikely] = useState(normaliseEstimate(item.estimate)?.likely ?? "");
  useEffect(() => setLikely(normaliseEstimate(item.estimate)?.likely ?? ""), [item.estimate]);
  const done = item.status === "completed";
  const commit = () => {
    const now = normaliseEstimate(item.estimate)?.likely ?? "";
    if (String(likely) === String(now)) return;
    onPatch(item, { estimate: likely === "" ? null : withLikely(item.estimate, Number(likely)) });
  };
  return (
    <li className="flex items-center gap-2 px-2 py-1.5 rounded-lg border border-edge bg-surface-2">
      <input
        type="checkbox"
        checked={done}
        onChange={() => onPatch(item, { status: done ? "not_started" : "completed" })}
        className="accent-primary shrink-0"
        aria-label={`${item.title} done`}
      />
      <button
        type="button"
        onClick={() => onOpen(item)}
        className={`min-w-0 flex-1 truncate text-left text-sm hover:underline underline-offset-2 ${done ? "text-fg-subtle line-through" : "text-fg"}`}
      >
        {item.title}
      </button>
      {waitsOn ? <span className="hidden sm:inline shrink-0 text-[11px] text-fg-subtle">waits on {waitsOn}</span> : null}
      {item.status === "in_progress" ? (
        <span className="shrink-0 px-2 py-0.5 rounded-full text-[11px] font-semibold bg-primary-soft text-primary">Doing</span>
      ) : !done ? (
        <button type="button" onClick={() => onPatch(item, { status: "in_progress" })} className="shrink-0 px-2 py-0.5 rounded-full text-[11px] text-fg-muted hover:text-fg hover:bg-surface-hover">
          Start
        </button>
      ) : null}
      <label className="shrink-0 flex items-center gap-1 text-xs text-fg-muted">
        <input
          type="number"
          inputMode="decimal"
          min="0"
          max={LIMITS.estimateHours}
          step="0.5"
          value={likely}
          onChange={(e) => setLikely(e.target.value)}
          onBlur={commit}
          onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()}
          placeholder="–"
          className="w-14 px-1.5 py-0.5 rounded-md bg-surface border border-edge text-right text-sm text-fg tabular-nums outline-none focus:border-focus"
          aria-label={`${item.title} likely hours`}
        />
        h
      </label>
    </li>
  );
}

function PlanStep({ area, business, project, items, onOpenTask, mutate, reload }) {
  const [goal, setGoal] = useState(project.goal);
  const [title, setTitle] = useState("");
  const [draft, setDraft] = useState(null);
  const [adding, setAdding] = useState(false);
  useEffect(() => setGoal(project.goal), [project.goal]);

  const patch = (item, fields) => mutate("/api/business/tasks", "PATCH", { id: item.id, ...fields }, "Could not save the task.");
  const addTask = async (e) => {
    e.preventDefault();
    if (!title.trim()) return;
    const ok = await mutate("/api/business/tasks", "POST", { areaId: area.id, projectId: project.id, title: title.trim() }, "Could not add the task.");
    if (ok) setTitle("");
  };

  // The reviewed AI tasks, added in order so "after" can point at the new ids
  // (they become the tasks' waitsOn).
  const addDraft = async () => {
    const tasks = cleanTaskOrder(draft.filter((t) => t.title.trim()));
    if (!tasks.length) return;
    setAdding(true);
    const ids = [];
    try {
      for (const task of tasks) {
        const res = await businessApi("/api/business/tasks", {
          method: "POST",
          body: {
            areaId: area.id,
            projectId: project.id,
            title: task.title.trim().slice(0, LIMITS.title),
            estimate: normaliseEstimate(task.estimate),
            waitsOn: task.after.map((i) => ids[i]).filter(Boolean),
          },
        });
        ids.push(res.task.id);
      }
      toast.success(`Added ${ids.length} task${ids.length === 1 ? "" : "s"}.`);
      setDraft(null);
    } catch (e) {
      toast.error(e.message || "Could not add the tasks.");
    } finally {
      setAdding(false);
      await reload();
    }
  };

  const open = items.filter((i) => i.status !== "completed");
  const missing = open.filter((i) => normaliseEstimate(i.estimate) == null).length;

  return (
    <div className="space-y-3">
      <Panel className="p-3 space-y-1.5">
        <label className="block text-sm font-semibold text-fg" htmlFor="project-goal">
          What done looks like
        </label>
        <textarea
          id="project-goal"
          className={`${inputClass} min-h-[4rem] resize-y`}
          value={goal}
          maxLength={LIMITS.goal}
          onChange={(e) => setGoal(e.target.value)}
          onBlur={() => goal.trim() !== project.goal && mutate("/api/business/projects", "PATCH", { id: project.id, goal: goal.trim() }, "Could not save the goal.")}
          placeholder="The outcome, so it is clear when the project is finished."
        />
      </Panel>

      <Panel className="p-3 space-y-2">
        <div className="flex items-center gap-2">
          <h3 className="flex-1 text-sm font-semibold text-fg">
            Tasks <span className="font-normal text-fg-subtle tabular-nums">{items.length}</span>
          </h3>
          {missing ? <span className="text-xs text-warning">{missing} without a time</span> : null}
          <HelpTip>
            Break the work down until each task is small enough to guess its time with confidence (the course calls this the work breakdown
            structure). Likely hours here; best and worst case, waits on and rush in the task itself.
          </HelpTip>
        </div>
        {items.length ? (
          <ul className="space-y-1">
            {items.map((item) => (
              <TaskRow key={item.id} item={item} onPatch={patch} onOpen={onOpenTask} />
            ))}
          </ul>
        ) : null}
        <form onSubmit={addTask} className="flex gap-2">
          <input className={`${inputClass} flex-1`} value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Add a task" maxLength={LIMITS.title} />
          <ActionButton type="submit" Icon={IconPlus} disabled={!title.trim()}>
            Add
          </ActionButton>
        </form>
        {draft ? (
          <div className="space-y-2 pt-1">
            <IdeaTasks idea={{ title: project.name, notes: project.goal }} tasks={draft} onChange={setDraft} businessId={business?.id || null} />
            <div className="flex justify-end gap-2">
              <ActionButton tone="ghost" onClick={() => setDraft(null)} disabled={adding}>
                Cancel
              </ActionButton>
              <ActionButton tone="primary" onClick={addDraft} busy={adding} disabled={!draft.some((t) => t.title.trim())}>
                Add {draft.filter((t) => t.title.trim()).length} to the project
              </ActionButton>
            </div>
          </div>
        ) : (
          <button type="button" onClick={() => setDraft([])} className="inline-flex items-center gap-1.5 text-sm font-semibold text-primary hover:underline underline-offset-2">
            <IconSpark className="w-4 h-4" /> Plan tasks with AI
          </button>
        )}
      </Panel>
    </div>
  );
}

function DoneBy({ project, summary, mutate }) {
  return (
    <span className="flex items-center gap-2 text-sm">
      <label className="text-fg-muted" htmlFor={`done-by-${project.id}`}>
        Done by
      </label>
      <input
        id={`done-by-${project.id}`}
        type="date"
        defaultValue={project.endDate || ""}
        key={project.endDate || "none"}
        onBlur={(e) => {
          const value = e.target.value || null;
          if (value !== project.endDate && (!value || /^(19|20)\d{2}-/.test(value))) {
            mutate("/api/business/projects", "PATCH", { id: project.id, endDate: value }, "Could not save the date.");
          }
        }}
        className="px-2 py-1 rounded-md bg-surface-2 border border-edge text-sm text-fg outline-none focus:border-focus"
      />
      {project.endDate && summary?.chance != null ? (
        <span className={`font-semibold tabular-nums ${chanceTone(summary.chance)}`}>{pct(summary.chance)} chance</span>
      ) : null}
    </span>
  );
}

function ScheduleStep({ project, items, plan, onOpenTask, mutate }) {
  const rows = plan ? plan.rows.filter((row) => row.project === project.id) : [];
  const summary = plan?.projects.find((p) => p.id === project.id) || null;
  const missing = rows.filter((row) => row.missing).length;
  return (
    <div className="space-y-3">
      <Panel className="p-3 flex flex-wrap items-center gap-x-4 gap-y-2">
        <DoneBy project={project} summary={summary} mutate={mutate} />
        <span className="flex-1" />
        {summary?.finishDay ? (
          <span className="text-sm text-fg tabular-nums">
            Done <span className="font-semibold">{shortDate(summary.finishDay)}</span>
            {summary.finish90Day !== summary.finishDay ? (
              <span className="text-fg-muted">
                {" "}
                · 90% <span className="font-semibold text-fg">{shortDate(summary.finish90Day)}</span>
              </span>
            ) : null}
            <span className="text-fg-muted"> · ~{formatHours(summary.hours)}</span>
          </span>
        ) : null}
        <HelpTip>
          The dates come from the whole Plan: with &quot;Just me&quot;, other projects share your hours, so this one starts when it gets its
          turn. Critical tasks have no slack: a delay there moves the end. Promise the 90% date. Change the order (waits on) in each task.
        </HelpTip>
      </Panel>
      <Panel className="p-3 space-y-1.5">
        {rows.length ? (
          <ul className="space-y-1">
            {rows.map((row) => (
              <li key={row.id} className="flex items-center gap-2 px-2 py-1.5 rounded-lg border border-edge bg-surface-2" title={row.critical ? "Critical: a delay here moves the end" : undefined}>
                <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${row.critical ? "bg-danger" : "bg-primary/70"}`} aria-hidden="true" />
                <button
                  type="button"
                  onClick={() => {
                    const task = items.find((t) => t.id === row.id);
                    if (task) onOpenTask(task);
                  }}
                  className="min-w-0 flex-1 truncate text-left text-sm text-fg hover:underline underline-offset-2"
                >
                  {row.title}
                </button>
                <span className="shrink-0 text-xs text-fg-muted tabular-nums">
                  {row.missing ? "no time" : `${weekdayDate(row.startDay)} → ${shortDate(row.endDay)}`}
                </span>
                <span className="hidden sm:inline shrink-0 w-24 text-right text-[11px] text-fg-subtle tabular-nums">
                  {row.critical ? "critical" : `slack ${formatHours(row.slack)}`}
                </span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-sm text-fg-muted">No open tasks to schedule.</p>
        )}
        {missing ? <p className="text-xs text-warning">{missing} task{missing === 1 ? " has" : "s have"} no time yet, so the end is too early.</p> : null}
        <Link href="/operations?section=areas" className="inline-block text-sm font-semibold text-primary hover:underline underline-offset-2">
          Open the Plan
        </Link>
      </Panel>
    </div>
  );
}

function ControlStep({ area, business, project, items, plan, planInput, onOpenTask, mutate, reload }) {
  const [crashing, setCrashing] = useState(false);
  const summary = plan?.projects.find((p) => p.id === project.id) || null;
  const planned = items.reduce((sum, i) => sum + (expectedHours(i.estimate) || 0), 0);
  const doneHours = items.filter((i) => i.status === "completed").reduce((sum, i) => sum + (expectedHours(i.estimate) || 0), 0);
  const doneCount = items.filter((i) => i.status === "completed").length;
  // Work done by hours when there are estimates, else by count.
  const donePart = planned > 0 ? doneHours / planned : items.length ? doneCount / items.length : 0;
  const spent = (project.actualMinutes || 0) / 60;
  const usedPart = planned > 0 ? spent / planned : 0;
  const over = spent > 0 && planned > 0 && usedPart > donePart + 0.15;
  // Open tasks by what can happen next: under way, ready (nothing it waits
  // on is open), waiting.
  const open = new Set(items.filter((i) => i.status !== "completed").map((i) => i.id));
  const doing = items.filter((i) => i.status === "in_progress");
  const todo = items.filter((i) => i.status === "not_started");
  const ready = todo.filter((i) => !(i.waitsOn || []).some((id) => open.has(id)));
  const waiting = todo.filter((i) => (i.waitsOn || []).some((id) => open.has(id)));
  const finished = items.filter((i) => i.status === "completed");
  const patch = (item, fields) => mutate("/api/business/tasks", "PATCH", { id: item.id, ...fields }, "Could not save the task.");
  const groups = [
    { key: "doing", label: "Under way", list: doing },
    { key: "ready", label: "Ready", list: ready },
    { key: "waiting", label: "Waiting", list: waiting },
  ].filter((g) => g.list.length);

  const applyCrash = async (estimates) => {
    try {
      // Planner tasks and (not yet moved) classic work items save to their own APIs.
      const sourceOf = (id) => (planInput?.items || []).find((i) => i.id === id)?.source || plan?.rows.find((r) => r.id === id)?.source;
      await Promise.all(
        [...estimates].map(([id, estimate]) =>
          businessApi(sourceOf(id) === "task" ? "/api/business/tasks" : "/api/business/items", { method: "PATCH", body: { id, estimate: normaliseEstimate(estimate) } }),
        ),
      );
      toast.success("Rushed times saved.");
      await reload();
      return true;
    } catch (e) {
      toast.error(e.message || "Could not save the times.");
      return false;
    }
  };

  return (
    <div className="space-y-3">
      <Panel className="p-3 space-y-3">
        <div className="space-y-1">
          <div className="flex items-center justify-between text-sm">
            <span className="text-fg">Work done</span>
            <span className="text-fg-muted tabular-nums">
              {Math.round(donePart * 100)}% · {doneCount}/{items.length} tasks
            </span>
          </div>
          <ProgressBar percent={donePart * 100} size="lg" label="Work done" />
        </div>
        <div className="space-y-1">
          <div className="flex items-center justify-between text-sm">
            <span className="text-fg">Time used</span>
            <span className="text-fg-muted tabular-nums">
              {formatHours(Math.round(spent * 10) / 10)} of ~{formatHours(Math.round(planned * 10) / 10)}
            </span>
          </div>
          <ProgressBar percent={usedPart * 100} size="lg" status={over ? "blocked" : undefined} label="Time used" />
        </div>
        {over ? (
          <p className="text-sm text-warning">More time used than work done: re-estimate what is left, cut scope, or speed up.</p>
        ) : spent === 0 ? (
          <p className="text-xs text-fg-muted">
            The hours come from the timer: start it on &quot;{area.name}&quot; with one of these tasks picked.
          </p>
        ) : null}
      </Panel>

      {project.kind !== "quick" ? (
        <Panel className="p-3 flex flex-wrap items-center gap-x-4 gap-y-2">
          <DoneBy project={project} summary={summary} mutate={mutate} />
          <span className="flex-1" />
          {summary?.finishDay ? (
            <span className="text-sm text-fg-muted tabular-nums">
              Expected {shortDate(summary.finishDay)} · 90% {shortDate(summary.finish90Day)}
            </span>
          ) : null}
          {project.endDate && summary?.chance != null && summary.chance < 0.9 ? (
            <ActionButton size="sm" tone="primary" onClick={() => setCrashing(true)}>
              Speed up
            </ActionButton>
          ) : null}
        </Panel>
      ) : null}

      <Panel className="p-3 space-y-3">
        {groups.length ? (
          groups.map((g) => (
            <section key={g.key} className="space-y-1.5">
              <h3 className="text-sm font-semibold text-fg">
                {g.label} <span className="font-normal text-fg-subtle tabular-nums">{g.list.length}</span>
              </h3>
              <ul className="space-y-1">
                {g.list.map((item) => (
                  <TaskRow key={item.id} item={item} onPatch={patch} onOpen={onOpenTask} openIds={open} />
                ))}
              </ul>
            </section>
          ))
        ) : (
          <p className="text-sm text-fg-muted">{items.length ? "Every task is done." : "No tasks yet: add them in Plan."}</p>
        )}
        {finished.length ? (
          <details>
            <summary className="cursor-pointer text-sm text-fg-muted hover:text-fg">Done · {finished.length}</summary>
            <ul className="mt-1.5 space-y-1">
              {finished.map((item) => (
                <TaskRow key={item.id} item={item} onPatch={patch} onOpen={onOpenTask} openIds={open} />
              ))}
            </ul>
          </details>
        ) : null}
      </Panel>

      <CrashDialog
        business={crashing ? { id: project.id, name: project.name, currency: business?.currency || "EUR" } : null}
        input={crashing ? planInput : null}
        onApply={applyCrash}
        onClose={() => setCrashing(false)}
      />
    </div>
  );
}

export default function ProjectView({ area, business = null, project, tasks: items = [], plan, planInput, onBack, onOpenTask, mutate, reload }) {
  const step = projectStepOf(items, project.kind);
  const steps = project.kind === "quick" ? STEPS.filter((s) => s.key !== "schedule") : STEPS;
  const [view, setView] = useState(step === "done" ? "control" : steps.some((s) => s.key === step) ? step : "plan");
  const [name, setName] = useState(project.name);
  useEffect(() => setName(project.name), [project.name]);
  const shown = steps.some((s) => s.key === view) ? view : "plan";
  const shared = useMemo(
    () => ({ area, business, project, items, plan, planInput, onOpenTask, mutate, reload }),
    [area, business, project, items, plan, planInput, onOpenTask, mutate, reload],
  );

  return (
    <div className="px-3 md:px-0 space-y-3" data-testid="project-view">
      <Panel className="p-3 flex flex-wrap items-center gap-2">
        <button type="button" onClick={onBack} className="p-1.5 rounded-md text-fg-subtle hover:text-fg hover:bg-surface-hover" aria-label={`Back to ${area.name}`}>
          <IconBack className="w-4 h-4" />
        </button>
        <input
          className="min-w-0 flex-1 basis-40 bg-transparent text-base font-semibold text-fg outline-none border-b border-transparent focus:border-focus"
          value={name}
          maxLength={LIMITS.projectName}
          onChange={(e) => setName(e.target.value)}
          onBlur={() => name.trim() && name.trim() !== project.name && mutate("/api/business/projects", "PATCH", { id: project.id, name: name.trim() }, "Could not rename it.")}
          onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()}
          aria-label="Project name"
        />
        <Segmented value={project.kind} options={KINDS} onChange={(kind) => mutate("/api/business/projects", "PATCH", { id: project.id, kind }, "Could not change it.")} label="Size" />
        <nav className="flex items-center gap-0.5 p-0.5 rounded-lg border border-edge bg-surface-2/80" aria-label="Project steps">
          {steps.map((s, i) => (
            <button
              key={s.key}
              type="button"
              onClick={() => setView(s.key)}
              aria-current={shown === s.key ? "step" : undefined}
              className={`flex items-center gap-1.5 px-2.5 py-1 rounded-md text-sm font-medium ${
                shown === s.key ? "bg-surface text-fg shadow-sm" : "text-fg-muted hover:text-fg"
              }`}
            >
              <span className="text-xs text-fg-subtle tabular-nums">{i + 1}</span>
              {s.label}
              {step === s.key ? <span className="w-1.5 h-1.5 rounded-full bg-primary" title="The step it is in" /> : null}
            </button>
          ))}
        </nav>
        {step === "done" ? <StepPill step="done" /> : null}
      </Panel>

      {shown === "plan" ? <PlanStep {...shared} /> : shown === "schedule" ? <ScheduleStep {...shared} /> : <ControlStep {...shared} />}
    </div>
  );
}
