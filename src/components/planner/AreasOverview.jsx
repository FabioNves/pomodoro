"use client";

// The Planner's Areas overview (the default of the Areas tab): the timeline
// on top, and below it every area (a Planner project: Lexis Hub, D-Movez,
// UniEuropeia…) with the projects inside it (its milestones), each with its
// progress from the tasks. Clicking an area or one of its projects opens the
// area's page. "+ Idea" (when the business feature is open to the user) puts
// a new idea in the Operations Inbox, already set to that area, to be
// decided in the weekly plan rather than started now.

import React, { useMemo, useState } from "react";
import toast from "react-hot-toast";
import ModalShell from "@/components/planner/ModalShell";
import { businessApi } from "@/lib/business/client";
import TimelineView from "@/components/planner/TimelineView";
import { StatusPill, ProgressBar, MilestoneMeta } from "@/components/planner/MilestoneBits";
import { getProjectColorMeta } from "@/lib/projectColors";
import { compareMilestones, idOf, milestoneProgress } from "@/lib/milestones";
import { StudioOrgsBlock } from "@/components/planner/StudioAreaLink";

function ProjectLine({ milestone, tasks, onOpen }) {
  const progress = milestoneProgress(milestone, tasks);
  return (
    <li>
      <button type="button" onClick={onOpen} className="w-full text-left px-2 py-1.5 rounded-lg hover:bg-surface-hover space-y-1">
        <span className="flex items-center gap-2">
          <span className="min-w-0 flex-1 truncate text-sm text-fg">{milestone.name}</span>
          {milestone.kind === "quick" ? (
            <span className="shrink-0 px-2 py-0.5 rounded-full border border-edge text-[11px] text-fg-muted">Quick job</span>
          ) : null}
          {milestone.status && milestone.status !== "planned" ? <StatusPill status={milestone.status} /> : null}
        </span>
        <ProgressBar percent={progress.percent} status={milestone.status} />
        <MilestoneMeta milestone={milestone} progress={progress} />
      </button>
    </li>
  );
}

function AreaCard({ area, milestones, tasks, onOpenArea, onIdea }) {
  const color = getProjectColorMeta(area.headerColor);
  const topTasks = tasks.filter((t) => !t.parentTask);
  const open = topTasks.filter((t) => !t.completed).length;
  const current = milestones.filter((m) => m.status !== "completed");
  const finished = milestones.filter((m) => m.status === "completed");
  // Standing business work (a topic: legal, money…) is counted on its own.
  const loose = topTasks.filter((t) => !t.completed && !idOf(t.milestone) && !t.topic).length;
  const standing = topTasks.filter((t) => !t.completed && !idOf(t.milestone) && t.topic).length;
  return (
    <section className={`rounded-2xl border bg-surface shadow-sm overflow-hidden ${color.borderClass}`}>
      <div className={`flex items-center gap-2 pr-2 ${color.headerClass}`}>
        <button type="button" onClick={() => onOpenArea(area)} className="min-w-0 flex-1 flex items-center gap-2 pl-3 py-2.5 text-left">
          <span className={`w-2.5 h-2.5 rounded-full shrink-0 ${color.swatchClass}`} />
          <span className="min-w-0 flex-1 truncate text-sm font-semibold text-fg">{area.name}</span>
          <span className="shrink-0 text-xs text-fg-muted tabular-nums">
            {current.length} project{current.length === 1 ? "" : "s"} · {open} open
          </span>
        </button>
        {onIdea ? (
          <button
            type="button"
            onClick={() => onIdea(area)}
            className="shrink-0 px-2 py-0.5 rounded-md bg-surface/70 border border-edge text-xs font-medium text-fg hover:bg-surface"
          >
            + Idea
          </button>
        ) : null}
      </div>
      <div className="p-2 space-y-1">
        {current.length ? (
          <ul className="space-y-0.5">
            {current.map((m) => (
              <ProjectLine key={m._id} milestone={m} tasks={tasks} onOpen={() => onOpenArea(area)} />
            ))}
          </ul>
        ) : (
          <p className="px-2 py-1.5 text-sm text-fg-subtle">No projects under way.</p>
        )}
        {loose || standing || finished.length ? (
          <p className="px-2 pt-1 text-xs text-fg-muted">
            {[
              loose ? `${loose} task${loose === 1 ? "" : "s"} outside a project` : null,
              standing ? `${standing} business task${standing === 1 ? "" : "s"}` : null,
              finished.length ? `${finished.length} done` : null,
            ]
              .filter(Boolean)
              .join(" · ")}
          </p>
        ) : null}
      </div>
    </section>
  );
}

/** A new idea for one area, saved to the Operations Inbox. */
function IdeaModal({ area, onClose }) {
  const [title, setTitle] = useState("");
  const [notes, setNotes] = useState("");
  const [busy, setBusy] = useState(false);
  const save = async (e) => {
    e?.preventDefault();
    if (!title.trim() || busy) return;
    setBusy(true);
    try {
      await businessApi("/api/business/ideas", { method: "POST", body: { title: title.trim(), notes: notes.trim(), area: String(area._id) } });
      toast.success("Saved to the Inbox.");
      onClose();
    } catch (err) {
      toast.error(err.message || "Could not save the idea.");
    } finally {
      setBusy(false);
    }
  };
  return (
    <ModalShell
      open
      onClose={onClose}
      title={`New idea for ${area.name}`}
      bodyClassName="px-5 py-4"
      footer={
        <div className="flex items-center justify-end gap-2">
          <a href="/operations?section=inbox" className="mr-auto text-xs text-fg-muted hover:text-fg hover:underline underline-offset-2">
            Open the Inbox
          </a>
          <button type="button" onClick={onClose} disabled={busy} className="px-3 py-1.5 rounded-lg text-sm text-fg-muted hover:bg-surface-hover">
            Cancel
          </button>
          <button
            type="button"
            onClick={save}
            disabled={!title.trim() || busy}
            className="px-3 py-1.5 rounded-lg bg-primary text-primary-fg text-sm font-medium disabled:opacity-50"
          >
            {busy ? "Saving…" : "Save to Inbox"}
          </button>
        </div>
      }
    >
      <form onSubmit={save} className="space-y-3">
        <input
          className="w-full px-3 py-2 rounded-lg bg-surface-2 border border-edge text-sm text-fg outline-none focus:border-focus"
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          placeholder="The idea, in a few words"
          maxLength={160}
          autoFocus
        />
        <textarea
          className="w-full min-h-[96px] px-3 py-2 rounded-lg bg-surface-2 border border-edge text-sm text-fg outline-none focus:border-focus"
          value={notes}
          onChange={(e) => setNotes(e.target.value)}
          placeholder="Notes (optional)"
          maxLength={2000}
        />
      </form>
    </ModalShell>
  );
}

export default function AreasOverview({ projects, milestones, tasks, tasksByProject, onOpenArea, onManageProject, onNewArea, onStudioChange, canAddIdea = false }) {
  const [ideaArea, setIdeaArea] = useState(null);
  const byArea = useMemo(() => {
    const map = new Map();
    for (const m of milestones) {
      const pid = idOf(m.project);
      map.set(pid, [...(map.get(pid) || []), m]);
    }
    for (const [k, list] of map) map.set(k, [...list].sort(compareMilestones));
    return map;
  }, [milestones]);

  return (
    <div className="h-full overflow-y-auto">
      <div className="border-b border-edge">
        <TimelineView
          compact
          projects={projects}
          milestones={milestones}
          tasks={tasks}
          onOpenProject={onOpenArea}
          onOpenMilestone={(project) => project && onOpenArea(project)}
          onManageProject={onManageProject}
        />
      </div>
      <div className="p-4 md:pr-8 space-y-3">
        <div className="flex items-center gap-2">
          <h2 className="flex-1 text-base font-semibold text-fg">Areas</h2>
          <button
            type="button"
            onClick={onNewArea}
            className="hidden md:inline-flex shrink-0 px-2.5 py-1 rounded-md bg-primary text-primary-fg text-xs font-medium"
          >
            + Area
          </button>
        </div>
        {projects.length ? (
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3 items-start">
            {projects.map((area) => (
              <AreaCard
                key={area._id}
                area={area}
                milestones={byArea.get(String(area._id)) || []}
                tasks={tasksByProject.get(String(area._id)) || []}
                onOpenArea={onOpenArea}
                onIdea={canAddIdea ? setIdeaArea : null}
              />
            ))}
          </div>
        ) : (
          <p className="text-sm text-fg-muted">Create an area to start adding projects and tasks.</p>
        )}
        <div className="pt-3">
          <StudioOrgsBlock projects={projects} onOpenArea={onOpenArea} onChanged={onStudioChange} />
        </div>
      </div>
      {ideaArea ? <IdeaModal key={String(ideaArea._id)} area={ideaArea} onClose={() => setIdeaArea(null)} /> : null}
    </div>
  );
}
