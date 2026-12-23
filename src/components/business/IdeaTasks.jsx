"use client";

// The tasks an idea takes, as an editable list: one row per task with its
// most likely hours and a remove button, a total, and "Break down with AI",
// which asks /api/business/ideas/breakdown for tasks with three time guesses
// each. The list is the caller's state: every change goes out through
// onChange, and the caller decides when to save it.

import React, { useState } from "react";
import toast from "react-hot-toast";
import { businessApi } from "@/lib/business/client";
import { formatHours, removeTask, totalHours, withLikely } from "@/lib/business/engine";
import { LIMITS } from "@/lib/business/phases";
import { ActionButton, IconPlus, IconX } from "@/components/business/businessUi";

export function IconSpark({ className = "w-4 h-4" }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden="true">
      <path d="M12 3l1.8 4.9L19 9.7l-5.2 1.8L12 16.5l-1.8-5L5 9.7l5.2-1.8L12 3zM19 15l.8 2.2L22 18l-2.2.8L19 21l-.8-2.2L16 18l2.2-.8L19 15z" />
    </svg>
  );
}

/** A "?" that shows its text on hover or focus: explanations live here, never in subtitles. */
export function HelpTip({ children, align = "end" }) {
  return (
    <span className="relative inline-flex group">
      <button
        type="button"
        className="w-5 h-5 rounded-full border border-edge text-[11px] font-bold text-fg-subtle hover:text-fg hover:border-fg-subtle focus:outline-none focus-visible:ring-2 focus-visible:ring-focus/50"
        aria-label="Help"
      >
        ?
      </button>
      <span
        role="tooltip"
        className={`pointer-events-none absolute top-full mt-1.5 z-30 w-64 p-2.5 rounded-lg bg-fg text-surface text-xs leading-snug shadow-lg opacity-0 group-hover:opacity-100 group-focus-within:opacity-100 transition-opacity ${
          align === "end" ? "right-0" : "left-0"
        }`}
      >
        {children}
      </span>
    </span>
  );
}

const rangeOf = (estimate) =>
  estimate ? `Best ${formatHours(estimate.optimistic)} · likely ${formatHours(estimate.likely)} · worst ${formatHours(estimate.pessimistic)}` : "No estimate";

export default function IdeaTasks({ idea, tasks = [], onChange, businessId = null }) {
  const [thinking, setThinking] = useState(false);
  const total = totalHours(tasks);

  const update = (index, patch) => onChange(tasks.map((task, i) => (i === index ? { ...task, ...patch } : task)));

  const addTask = () => {
    if (tasks.length >= LIMITS.tasksPerIdea) return;
    onChange([...tasks, { title: "", phase: "build", area: "", estimate: null, after: [] }]);
  };

  const askAi = async () => {
    if (!idea?.title?.trim()) {
      toast.error("Give the idea a title first.");
      return;
    }
    setThinking(true);
    try {
      const kept = tasks.filter((task) => task.title.trim());
      const res = await businessApi("/api/business/ideas/breakdown", {
        method: "POST",
        body: {
          title: idea.title.trim(),
          notes: idea.notes || "",
          businessId: businessId || null,
          existing: kept.map((task) => task.title.trim()),
        },
      });
      // New tasks go after the ones already kept; their positions move with them.
      const offset = kept.length;
      const added = res.tasks.map((task) => ({ ...task, after: task.after.map((n) => n + offset) }));
      onChange([...kept, ...added].slice(0, LIMITS.tasksPerIdea));
      toast.success(`${added.length} tasks suggested. Remove the ones you don't need.`, { id: "idea-ai" });
    } catch (e) {
      toast.error(e.message || "Could not break the idea down.");
    } finally {
      setThinking(false);
    }
  };

  return (
    <div className="space-y-2" data-testid="idea-tasks">
      <div className="flex items-center gap-2">
        <h4 className="text-sm font-semibold text-fg">Tasks</h4>
        {tasks.length ? (
          <span className="text-xs text-fg-muted tabular-nums" title={`Range ${formatHours(total.low)} – ${formatHours(total.high)}`}>
            {tasks.length} · ~{formatHours(total.expected)}
            {total.missing ? ` · ${total.missing} without time` : ""}
          </span>
        ) : null}
        <HelpTip align="start">
          Times are hours of focused work. The AI gives a best, likely and worst case for each task; the total is the PERT expected
          time, (best + 4 × likely + worst) / 6. Edit the hours to change the likely case; best and worst move with it. Tasks the AI
          puts in order wait for each other once planned.
        </HelpTip>
        <span className="flex-1" />
        <ActionButton size="sm" tone="ghost" Icon={IconPlus} onClick={addTask} disabled={tasks.length >= LIMITS.tasksPerIdea}>
          Task
        </ActionButton>
        <ActionButton size="sm" tone="accent" Icon={IconSpark} busy={thinking} onClick={askAi}>
          <span className="whitespace-nowrap">
            {tasks.length ? "More" : "Break down"}
            <span className="sr-only sm:not-sr-only"> with AI</span>
          </span>
        </ActionButton>
      </div>

      {tasks.length ? (
        <ol className="divide-y divide-edge border border-edge rounded-xl overflow-hidden bg-surface-2">
          {tasks.map((task, index) => (
            <li key={index} className="flex items-center gap-2 pl-3 pr-1.5 py-1.5">
              <span className="w-5 shrink-0 text-xs text-fg-subtle tabular-nums">{index + 1}</span>
              <input
                value={task.title}
                onChange={(e) => update(index, { title: e.target.value.slice(0, LIMITS.title) })}
                placeholder="What has to be done"
                className="flex-1 min-w-0 bg-transparent text-sm text-fg outline-none placeholder:text-fg-subtle"
                aria-label={`Task ${index + 1}`}
              />
              {task.after?.length ? (
                <span className="hidden sm:inline text-[11px] text-fg-subtle shrink-0" title="Waits for these tasks">
                  after {task.after.map((n) => n + 1).join(", ")}
                </span>
              ) : null}
              <label className="shrink-0 flex items-center gap-1 text-xs text-fg-muted" title={rangeOf(task.estimate)}>
                <input
                  type="number"
                  inputMode="decimal"
                  min="0"
                  max={LIMITS.estimateHours}
                  step="0.5"
                  value={task.estimate?.likely ?? ""}
                  onChange={(e) => {
                    const raw = e.target.value;
                    update(index, { estimate: raw === "" ? null : withLikely(task.estimate, Math.min(LIMITS.estimateHours, Number(raw))) });
                  }}
                  placeholder="–"
                  className="w-14 px-1.5 py-1 rounded-md bg-surface border border-edge text-right text-sm text-fg tabular-nums outline-none focus:border-focus"
                  aria-label={`Hours for task ${index + 1}`}
                />
                h
              </label>
              <button
                type="button"
                onClick={() => onChange(removeTask(tasks, index))}
                className="shrink-0 p-1.5 rounded-lg text-fg-subtle hover:text-danger hover:bg-surface-hover"
                aria-label={`Remove task ${index + 1}`}
              >
                <IconX className="w-3.5 h-3.5" />
              </button>
            </li>
          ))}
        </ol>
      ) : (
        <p className="text-sm text-fg-muted py-1">
          {thinking ? "Thinking about what it takes…" : "No tasks yet. Add them, or let the AI suggest them with time estimates."}
        </p>
      )}
    </div>
  );
}

/** The list as it is saved: tasks with no title left out (what waited for them keeps its order). */
export function savedTasks(tasks = []) {
  let list = tasks.map((task) => ({ ...task, title: task.title.trim() }));
  for (let i = list.length - 1; i >= 0; i -= 1) {
    if (!list[i].title) list = removeTask(list, i);
  }
  return list;
}
