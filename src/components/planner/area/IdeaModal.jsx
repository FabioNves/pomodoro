"use client";

// "+ Idea": write an idea down for an area, with its tasks if wanted (typed,
// or suggested by the AI). "Save idea" leaves it waiting in the area's Inbox
// (or, with a date, until that day). "Start project" saves it too, then hands
// it to `onStart`, which opens the project form filled in from it: closing
// that form loses nothing, the idea is in the Inbox. Used by the area page
// and the Areas overview.

import React, { useId, useState } from "react";
import ModalShell from "@/components/planner/ModalShell";
import IdeaTasks, { HelpTip, savedTasks } from "@/components/business/IdeaTasks";
import { LIMITS } from "@/lib/business/phases";
import { localDay } from "@/lib/business/dates";

const inputClass =
  "w-full px-3 py-2 rounded-lg bg-surface-2 border border-edge text-sm text-fg outline-none focus:ring-2 focus:ring-focus/40";

export default function IdeaModal({ area, onSave, onStart, onClose }) {
  const [title, setTitle] = useState("");
  const [notes, setNotes] = useState("");
  const [revisitOn, setRevisitOn] = useState("");
  const [tasks, setTasks] = useState([]);
  const [busy, setBusy] = useState(null); // "save" | "start"
  const [error, setError] = useState("");

  const formId = useId();

  const submit = async (start) => {
    if (!title.trim() || busy) return;
    setBusy(start ? "start" : "save");
    setError("");
    try {
      const idea = await onSave(
        { title: title.trim(), notes: notes.trim(), tasks: savedTasks(tasks), revisitOn: start ? null : revisitOn || null },
        { start },
      );
      onClose();
      if (start) onStart(idea);
    } catch (err) {
      setError(err?.message || "Could not save the idea. Try again.");
      setBusy(null);
    }
  };

  return (
    <ModalShell
      open
      onClose={onClose}
      title={`New idea for ${area.name}`}
      closeOnBackdrop={false}
      bodyClassName="p-4 sm:p-5"
      footer={
        <>
          <button type="button" onClick={onClose} className="px-3 py-1.5 rounded-lg text-fg-muted text-sm hover:text-fg hover:bg-surface-hover">
            Cancel
          </button>
          <button
            type="button"
            onClick={() => submit(true)}
            disabled={!title.trim() || Boolean(busy)}
            className="px-3 py-1.5 rounded-lg bg-surface-2 border border-edge text-fg text-sm hover:bg-surface-hover disabled:opacity-50"
          >
            {busy === "start" ? "Starting…" : "Start project"}
          </button>
          <button
            type="submit"
            form={formId}
            disabled={!title.trim() || Boolean(busy)}
            className="px-3 py-1.5 rounded-lg bg-primary hover:bg-primary-hover text-primary-fg text-sm disabled:opacity-50"
          >
            {busy === "save" ? "Saving…" : "Save idea"}
          </button>
        </>
      }
    >
      <form
        id={formId}
        onSubmit={(e) => {
          e.preventDefault();
          submit(false);
        }}
        className="space-y-3"
      >
        <input
          value={title}
          onChange={(e) => setTitle(e.target.value.slice(0, LIMITS.title))}
          placeholder="The idea, in a few words"
          aria-label="Idea"
          className={inputClass}
          autoFocus
        />
        <textarea
          value={notes}
          onChange={(e) => setNotes(e.target.value.slice(0, LIMITS.notes))}
          placeholder="Notes: why, for whom, what done looks like (optional)"
          aria-label="Notes"
          rows={3}
          className={`${inputClass} resize-y`}
        />
        {/* Enter in a task must not save the idea. */}
        <div
          onKeyDown={(e) => {
            if (e.key === "Enter" && e.target.tagName === "INPUT") e.preventDefault();
          }}
        >
          <IdeaTasks idea={{ title, notes }} tasks={tasks} onChange={setTasks} />
        </div>
        <label className="block max-w-56">
          <span className="flex items-center gap-1.5 min-h-5 mb-1 text-xs font-medium text-fg-muted">
            Look at it again on
            <HelpTip align="start">Optional. Until that day it stays folded under Later in the area&apos;s Inbox.</HelpTip>
          </span>
          <input
            type="date"
            value={revisitOn}
            min={localDay(1)}
            onChange={(e) => setRevisitOn(e.target.value)}
            className={inputClass}
          />
        </label>
        {error ? (
          <p className="text-sm text-danger" role="alert">
            {error}
          </p>
        ) : null}
      </form>
    </ModalShell>
  );
}
