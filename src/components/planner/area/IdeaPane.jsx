"use client";

// An idea opened on the area page (the right side of AreaSplit): its title,
// notes and tasks (edited in place, saved on their own a moment after
// typing stops) and what to do with it: Start (the project form, filled in
// from the idea), Later or Drop.

import React, { useEffect, useRef, useState } from "react";
import toast from "react-hot-toast";
import { IconDotsVertical } from "@/components/planner/TaskRow";
import { IconBack, PopoverMenu, Segmented } from "@/components/notebook/notebookUi";
import IdeaTasks, { HelpTip, savedTasks } from "@/components/business/IdeaTasks";
import { LIMITS } from "@/lib/business/phases";
import { localDay, shortDate } from "@/lib/business/dates";
import { sizeOfIdea, waitingStateOf } from "@/components/areas/useAreaIdeas";

const KINDS = [
  { value: "quick", label: "Quick job" },
  { value: "project", label: "Project" },
];

export function IconBulb({ className = "w-4 h-4" }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden="true">
      <path d="M9 18h6M10 21h4M12 3a6 6 0 00-3.6 10.8c.6.5 1 1.2 1.1 2V16h5v-.2c.1-.8.5-1.5 1.1-2A6 6 0 0012 3z" />
    </svg>
  );
}

const sameTasks = (a, b) => JSON.stringify(savedTasks(a)) === JSON.stringify(b);

export default function IdeaPane({ idea, page, onBack }) {
  const actions = page.ideaActions;
  const [draft, setDraft] = useState(() => ({ title: idea.title, notes: idea.notes, tasks: idea.tasks }));
  const [kind, setKind] = useState(null); // null: from the size of the tasks
  const [busy, setBusy] = useState(null);
  const state = waitingStateOf(idea);
  const size = kind || sizeOfIdea(savedTasks(draft.tasks));

  // Save what changed a moment after typing stops, and on leaving the idea.
  const latest = useRef({ idea, draft });
  latest.current = { idea, draft };
  const flush = useRef(null);
  flush.current = async () => {
    const { idea: current, draft: d } = latest.current;
    const patch = {};
    if (d.title.trim() && d.title.trim() !== current.title) patch.title = d.title.trim();
    if (d.notes !== current.notes) patch.notes = d.notes;
    if (!sameTasks(d.tasks, current.tasks)) patch.tasks = savedTasks(d.tasks);
    if (!Object.keys(patch).length) return current;
    try {
      return await actions.save(current, patch);
    } catch (e) {
      toast.error(e.message || "Could not save the idea.");
      return null;
    }
  };
  useEffect(() => {
    const timer = setTimeout(() => flush.current(), 800);
    return () => clearTimeout(timer);
  }, [draft]);
  useEffect(() => () => void flush.current(), []);

  const set = (patch) => setDraft((prev) => ({ ...prev, ...patch }));

  const decide = async (key, patch, message) => {
    setBusy(key);
    try {
      const saved = await flush.current();
      if (!saved) return;
      await actions.save(saved, patch);
      if (message) toast(message, { id: "idea-decide" });
    } catch (e) {
      toast.error(e.message || "That did not work.");
    } finally {
      setBusy(null);
    }
  };
  const later = (days) => {
    const day = localDay(days);
    decide("later", { status: "inbox", revisitOn: day }, `Back in the Inbox on ${shortDate(day)}.`);
  };
  const start = async () => {
    const saved = await flush.current();
    if (saved) actions.onStart(saved, savedTasks(draft.tasks), size);
  };
  const remove = async () => {
    if (!window.confirm(`Delete "${idea.title}" for good?`)) return;
    try {
      await actions.remove(idea);
      onBack();
    } catch (e) {
      toast.error(e.message || "Could not delete the idea.");
    }
  };

  const button = "px-3 py-1.5 rounded-lg text-sm font-medium disabled:opacity-50";
  return (
    <div className="h-full p-3 sm:p-5 space-y-3">
      <button type="button" onClick={onBack} className="@2xl:hidden inline-flex items-center gap-1 text-xs font-medium text-fg-muted hover:text-fg">
        <IconBack className="w-3.5 h-3.5" />
        All projects
      </button>
      <div className="flex items-start gap-2.5 min-w-0">
        <span className="mt-1 w-6 h-6 shrink-0 rounded-full bg-warning-soft text-warning inline-flex items-center justify-center">
          <IconBulb className="w-3.5 h-3.5" />
        </span>
        <div className="flex-1 min-w-0">
          <input
            value={draft.title}
            onChange={(e) => set({ title: e.target.value.slice(0, LIMITS.title) })}
            placeholder="The idea in a few words"
            aria-label="Idea"
            className={`w-full bg-transparent text-lg font-semibold leading-8 outline-none placeholder:text-fg-subtle ${state === "dropped" ? "text-fg-subtle line-through" : "text-fg"}`}
          />
          <p className="text-xs text-fg-subtle">
            {state === "later" ? `Idea · back in the Inbox on ${shortDate(idea.revisitOn)}` : state === "dropped" ? "Dropped idea" : "Idea · not started"}
          </p>
        </div>
        <PopoverMenu
          label={`Options for ${idea.title}`}
          trigger={<IconDotsVertical className="w-4 h-4" />}
          className="shrink-0 mt-1 p-1 rounded-md text-fg-subtle hover:text-fg hover:bg-surface-hover"
          items={[
            state === "later" ? { label: "Back to the Inbox now", onClick: () => decide("now", { revisitOn: null }) } : null,
            { label: "Delete for good", danger: true, onClick: remove },
          ]}
        />
      </div>

      <textarea
        value={draft.notes}
        onChange={(e) => set({ notes: e.target.value.slice(0, LIMITS.notes) })}
        rows={3}
        placeholder="Notes: why, for whom, what done looks like"
        aria-label="Notes"
        className="w-full px-3 py-2 rounded-lg bg-surface-2 border border-edge text-sm text-fg outline-none placeholder:text-fg-subtle focus:border-focus resize-y"
      />

      <IdeaTasks idea={draft} tasks={draft.tasks} onChange={(tasks) => set({ tasks })} />

      <div className="flex flex-wrap items-center gap-2 pt-3 border-t border-edge">
        {state === "dropped" ? (
          <button
            type="button"
            className={`${button} bg-surface-2 border border-edge text-fg hover:bg-surface-hover`}
            disabled={busy === "restore"}
            onClick={() => decide("restore", { status: "inbox", revisitOn: null }, "Back in the Inbox.")}
          >
            Back to the Inbox
          </button>
        ) : (
          <>
            <div className="flex items-center gap-1.5 w-full sm:w-auto">
              <Segmented value={size} options={KINDS} onChange={setKind} label="Start it as" />
              <HelpTip align="start">
                A quick job is a short checklist: no schedule, and it doesn&apos;t count toward the {LIMITS.wipIdeas} projects with open
                work. A project is planned, scheduled and followed through. It starts from the size of the tasks: up to{" "}
                {LIMITS.quickTasks} tasks and {LIMITS.quickHours} hours is a quick job.
              </HelpTip>
            </div>
            <span className="flex-1" />
            <button
              type="button"
              className={`${button} text-fg-muted hover:text-fg hover:bg-surface-hover`}
              disabled={busy === "drop"}
              onClick={() => decide("drop", { status: "dropped" }, "Dropped. It's kept under Dropped in the Inbox.")}
            >
              Drop
            </button>
            <PopoverMenu
              label="Later"
              trigger={<span className="whitespace-nowrap">Later…</span>}
              className={`${button} bg-surface-2 border border-edge text-fg hover:bg-surface-hover`}
              items={[
                { label: "Next week", onClick: () => later(7) },
                { label: "In a month", onClick: () => later(30) },
                { label: "In three months", onClick: () => later(90) },
              ]}
            />
            <button
              type="button"
              className={`${button} bg-primary text-primary-fg hover:bg-primary-hover`}
              disabled={!draft.title.trim() || (page.ideasFull && size !== "quick")}
              onClick={start}
            >
              Start
            </button>
            {page.ideasFull && size !== "quick" ? (
              <p className="basis-full text-right text-xs text-warning">
                {LIMITS.wipIdeas} projects started from ideas still have open work. Finish one first, or start this as a quick job.
              </p>
            ) : null}
          </>
        )}
      </div>
    </div>
  );
}
