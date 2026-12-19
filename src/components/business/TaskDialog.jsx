"use client";

// One Planner task as Operations plans it (Business page v2, the Plan):
// title, status, notes, its time (best / likely / worst), how fast it could
// go if rushed, the tasks it waits on, its project or topic, a link out.
// Opened with ?task= so the Plan can link straight to it. Every change is
// saved through `mutate` (PATCH /api/business/tasks), which reloads.

import React, { useEffect, useState } from "react";
import ModalShell from "@/components/planner/ModalShell";
import Dropdown from "@/components/ui/Dropdown";
import LinkField from "@/components/business/LinkField";
import { HelpTip } from "@/components/business/IdeaTasks";
import { TOPICS } from "@/lib/business/topics";
import { LIMITS } from "@/lib/business/phases";
import { expectedHours, formatHours, normaliseEstimate } from "@/lib/business/engine";
import { Segmented } from "@/components/notebook/notebookUi";
import { ActionButton, IconTrash, IconX, inputClass } from "@/components/business/businessUi";

const STATUSES = [
  { value: "not_started", label: "Not started" },
  { value: "in_progress", label: "In progress" },
  { value: "completed", label: "Completed" },
];
const GUESSES = [
  { key: "optimistic", label: "Best" },
  { key: "likely", label: "Likely" },
  { key: "pessimistic", label: "Worst" },
];
const numberInput =
  "px-2 py-1 rounded-md bg-surface-2 border border-edge text-right text-sm text-fg tabular-nums outline-none focus:border-focus";
const blurOnEnter = (e) => e.key === "Enter" && e.currentTarget.blur();

/** A labelled block (a plain heading, not a small-caps label). */
function Block({ label, children }) {
  return (
    <div className="space-y-1.5">
      <span className="block text-sm font-semibold text-fg">{label}</span>
      {children}
    </div>
  );
}

function EstimateRow({ task, onSave }) {
  const toText = (e) => Object.fromEntries(GUESSES.map((g) => [g.key, e?.[g.key] ?? ""]));
  const [values, setValues] = useState(() => toText(task.estimate));
  useEffect(() => setValues(toText(task.estimate)), [task.id, task.estimate]);
  const commit = () => {
    const likely = values.likely === "" ? null : Number(values.likely);
    const next =
      likely == null
        ? null
        : normaliseEstimate({
            likely,
            optimistic: values.optimistic === "" ? undefined : Number(values.optimistic),
            pessimistic: values.pessimistic === "" ? undefined : Number(values.pessimistic),
          });
    if (JSON.stringify(next) !== JSON.stringify(normaliseEstimate(task.estimate))) onSave({ estimate: next });
  };
  const expected = expectedHours(task.estimate);
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
      <span className="text-sm font-semibold text-fg">Time</span>
      {GUESSES.map((g) => (
        <label key={g.key} className="flex items-center gap-1.5 text-xs text-fg-muted">
          {g.label}
          <input
            type="number"
            inputMode="decimal"
            min="0"
            max={LIMITS.estimateHours}
            step="0.5"
            value={values[g.key]}
            onChange={(e) => setValues((prev) => ({ ...prev, [g.key]: e.target.value }))}
            onBlur={commit}
            onKeyDown={blurOnEnter}
            placeholder="–"
            className={`w-16 ${numberInput}`}
          />
          h
        </label>
      ))}
      <span className="text-xs text-fg-muted tabular-nums">{expected != null ? `Expected ~${formatHours(expected)}` : ""}</span>
      <HelpTip>
        Hours of focused work: the best case, the most likely and the worst case. Expected = (best + 4 × likely + worst) / 6. Only
        &quot;likely&quot; is needed; the others default to it.
      </HelpTip>
    </div>
  );
}

function RushRow({ task, onSave }) {
  const toText = (c) => ({ hours: c?.hours ?? "", cost: c?.cost ?? "" });
  const [values, setValues] = useState(() => toText(task.crash));
  useEffect(() => setValues(toText(task.crash)), [task.id, task.crash]);
  const commit = () => {
    const hours = values.hours === "" ? null : Number(values.hours);
    const cost = values.cost === "" ? null : Number(values.cost);
    const next = hours == null || !Number.isFinite(hours) ? null : { hours: Math.max(0, hours), cost: Number.isFinite(cost) ? Math.max(0, cost) : null };
    if (JSON.stringify(next) !== JSON.stringify(task.crash ?? null)) onSave({ crash: next });
  };
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
      <span className="text-sm font-semibold text-fg">Rush</span>
      <label className="flex items-center gap-1.5 text-xs text-fg-muted">
        Fastest
        <input
          type="number"
          inputMode="decimal"
          min="0"
          max={LIMITS.estimateHours}
          step="0.5"
          value={values.hours}
          onChange={(e) => setValues((prev) => ({ ...prev, hours: e.target.value }))}
          onBlur={commit}
          onKeyDown={blurOnEnter}
          placeholder="–"
          className={`w-16 ${numberInput}`}
        />
        h
      </label>
      <label className="flex items-center gap-1.5 text-xs text-fg-muted">
        Extra cost
        <input
          type="number"
          inputMode="decimal"
          min="0"
          step="10"
          value={values.cost}
          onChange={(e) => setValues((prev) => ({ ...prev, cost: e.target.value }))}
          onBlur={commit}
          onKeyDown={blurOnEnter}
          placeholder="–"
          className={`w-20 ${numberInput}`}
        />
      </label>
      <HelpTip>
        If this had to go faster (hand it to an agent, pay for help, cut scope): the fewest hours it could take and what that costs extra.
        Speed up rushes the tasks where an hour saved costs least. Left empty, the best case counts as the fastest, at an unknown cost.
      </HelpTip>
    </div>
  );
}

export default function TaskDialog({ task, tasks = [], projects = [], onClose, mutate }) {
  const [title, setTitle] = useState(task?.title || "");
  const [notes, setNotes] = useState(task?.notes || "");
  const [confirmDelete, setConfirmDelete] = useState(false);
  useEffect(() => {
    setTitle(task?.title || "");
    setNotes(task?.notes || "");
    setConfirmDelete(false);
  }, [task?.id, task?.title, task?.notes]);

  if (!task) return <ModalShell open={false} onClose={onClose} />;

  const save = (fields) => mutate("/api/business/tasks", "PATCH", { id: task.id, ...fields }, "Could not save the task.");
  const byId = new Map(tasks.map((t) => [t.id, t]));
  const waits = task.waitsOn.map((id) => byId.get(id)).filter(Boolean);
  const candidates = tasks.filter((t) => t.id !== task.id && t.status !== "completed" && !task.waitsOn.includes(t.id));
  const remove = async () => {
    if (!confirmDelete) return setConfirmDelete(true);
    const ok = await mutate("/api/business/tasks", "DELETE", { id: task.id }, "Could not delete the task.");
    if (ok) onClose();
  };

  return (
    <ModalShell
      open
      onClose={onClose}
      title="Task"
      bodyClassName="px-5 py-4"
      footer={
        <div className="flex items-center justify-between gap-2">
          <ActionButton tone="ghost" Icon={IconTrash} onClick={remove} className="text-danger">
            {confirmDelete ? "Delete it" : "Delete"}
          </ActionButton>
          <ActionButton tone="primary" onClick={onClose}>
            Done
          </ActionButton>
        </div>
      }
    >
      <div className="space-y-4">
        <input
          className={`${inputClass} text-base font-semibold`}
          value={title}
          maxLength={LIMITS.title}
          onChange={(e) => setTitle(e.target.value)}
          onBlur={() => title.trim() && title.trim() !== task.title && save({ title: title.trim() })}
          onKeyDown={blurOnEnter}
          aria-label="Task title"
        />
        <Segmented value={task.status} options={STATUSES} onChange={(status) => save({ status })} size="md" label="Status" />
        <EstimateRow task={task} onSave={save} />
        {expectedHours(task.estimate) ? <RushRow task={task} onSave={save} /> : null}

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <Block label="Project">
            <Dropdown
              value={task.project || ""}
              options={[{ value: "", label: "No project" }, ...projects.map((p) => ({ value: p.id, label: p.name }))]}
              onChange={(value) => save({ projectId: value || null })}
              block
            />
          </Block>
          {task.project ? null : (
            <Block label="Topic">
              <Dropdown
                value={task.topic || ""}
                options={[{ value: "", label: "No topic" }, ...TOPICS.map((t) => ({ value: t.key, label: t.label }))]}
                onChange={(value) => save({ topic: value || null })}
                block
              />
            </Block>
          )}
        </div>

        <div className="space-y-1.5">
          <span className="block text-sm font-semibold text-fg">Waits on</span>
          {waits.length ? (
            <ul className="flex flex-wrap gap-1.5">
              {waits.map((w) => (
                <li key={w.id} className="inline-flex items-center gap-1 pl-2.5 pr-1 py-0.5 rounded-full border border-edge bg-surface-2 text-xs text-fg">
                  <span className={w.status === "completed" ? "line-through text-fg-subtle" : ""}>{w.title}</span>
                  <button
                    type="button"
                    onClick={() => save({ waitsOn: task.waitsOn.filter((id) => id !== w.id) })}
                    className="p-0.5 rounded-full text-fg-subtle hover:text-fg hover:bg-surface-hover"
                    aria-label={`Stop waiting on ${w.title}`}
                  >
                    <IconX className="w-3 h-3" />
                  </button>
                </li>
              ))}
            </ul>
          ) : null}
          {candidates.length ? (
            <Dropdown
              value=""
              placeholder="Add a task it waits on…"
              options={candidates.map((t) => ({ value: t.id, label: t.title }))}
              onChange={(value) => value && save({ waitsOn: [...task.waitsOn, value] })}
              compact
            />
          ) : waits.length ? null : (
            <p className="text-xs text-fg-subtle">No other open tasks in this area.</p>
          )}
        </div>

        <Block label="Notes">
          <textarea
            className={`${inputClass} min-h-[5rem] resize-y`}
            value={notes}
            maxLength={LIMITS.notes}
            onChange={(e) => setNotes(e.target.value)}
            onBlur={() => notes !== task.notes && save({ notes })}
            placeholder="What you decided, links, numbers. Saved when you leave the field."
          />
        </Block>
        <LinkField value={task.link} onSave={(link) => save({ link })} />
      </div>
    </ModalShell>
  );
}
