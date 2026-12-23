"use client";

// The Areas overview (the default view of Operations → Areas): every area (a
// Planner project: Lexis Hub, D-Movez, UniEuropeia…) with the projects inside it (its milestones), each with its
// progress from the tasks. Clicking an area or one of its projects opens the
// area's page. "+ Idea" (when ideas are open to the user) writes an idea
// down in that area's Inbox, to be started, put off or dropped from the
// area page. Ideas saved before they had to belong to an area are listed on
// top, to be filed.

import React, { useMemo, useState } from "react";
import toast from "react-hot-toast";
import Dropdown from "@/components/ui/Dropdown";
import IdeaModal from "@/components/planner/area/IdeaModal";
import { IconBulb } from "@/components/planner/area/IdeaPane";
import { waitingStateOf } from "@/components/areas/useAreaIdeas";
import { StatusPill, ProgressBar, MilestoneMeta } from "@/components/planner/MilestoneBits";
import { getProjectColorMeta } from "@/lib/projectColors";
import { compareMilestones, idOf, milestoneProgress } from "@/lib/milestones";
import { StudioOrgsBlock } from "@/components/planner/StudioAreaLink";
import { IconArea, IconProject, IconTask, areaText } from "@/components/areas/AreaIcons";

function ProjectLine({ milestone, tasks, tone, onOpen }) {
  const progress = milestoneProgress(milestone, tasks);
  return (
    <li>
      <button type="button" onClick={onOpen} className="w-full text-left px-2 py-1.5 rounded-lg hover:bg-surface-hover space-y-1">
        <span className="flex items-center gap-2">
          <IconProject className={`w-4 h-4 shrink-0 ${tone}`} />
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

function AreaCard({ area, milestones, tasks, ideaCount = 0, onOpenArea, onIdea }) {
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
          <IconArea className={`w-4 h-4 shrink-0 ${areaText(area.headerColor)}`} />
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
              <ProjectLine key={m._id} milestone={m} tasks={tasks} tone={areaText(area.headerColor)} onOpen={() => onOpenArea(area)} />
            ))}
          </ul>
        ) : (
          <p className="px-2 py-1.5 text-sm text-fg-subtle">No projects under way.</p>
        )}
        {ideaCount ? (
          <button
            type="button"
            onClick={() => onOpenArea(area)}
            className="w-full flex items-center gap-1.5 px-2 pt-1 text-left text-xs text-fg-muted hover:text-fg"
          >
            <IconBulb className="w-3.5 h-3.5 text-warning" />
            {ideaCount} idea{ideaCount === 1 ? "" : "s"} in the Inbox
          </button>
        ) : null}
        {loose || standing || finished.length ? (
          <p className="flex items-center gap-1.5 px-2 pt-1 text-xs text-fg-muted">
            <IconTask className="w-3.5 h-3.5 shrink-0 text-fg-subtle" />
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

/** Ideas written down before an idea had to belong to an area: file each one. */
function UnfiledIdeas({ ideas, projects, store }) {
  const options = projects.map((p) => ({ value: String(p._id), label: p.name, colorClass: getProjectColorMeta(p.headerColor).swatchClass, icon: IconArea }));
  return (
    <section className="rounded-2xl border border-warning/30 bg-warning-soft/40 p-3 space-y-2">
      <h3 className="flex items-center gap-1.5 text-sm font-semibold text-fg">
        <IconBulb className="w-4 h-4 text-warning" />
        Ideas without an area
        <span className="text-xs font-normal text-fg-muted">{ideas.length}</span>
      </h3>
      <ul className="space-y-1">
        {ideas.map((idea) => (
          <li key={idea.id} className="flex flex-wrap items-center gap-2 rounded-lg bg-surface px-2.5 py-1.5">
            <span className="flex-1 min-w-40 truncate text-sm text-fg">{idea.title}</span>
            <Dropdown
              value={null}
              options={options}
              placeholder="Move to an area…"
              menuLabel="Area"
              align="end"
              onChange={async (areaId) => {
                try {
                  await store.save(idea, { area: areaId });
                  toast.success(`Moved to ${projects.find((p) => String(p._id) === areaId)?.name || "the area"}.`);
                } catch (e) {
                  toast.error(e.message || "Could not move the idea.");
                }
              }}
            />
          </li>
        ))}
      </ul>
    </section>
  );
}

export default function AreasOverview({ projects, milestones, tasksByProject, onOpenArea, onStudioChange, ideas = null, onStartIdea }) {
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
      <div className="p-3 sm:p-4 space-y-3">
        {ideas && projects.length && (ideas.byArea.get("") || []).some((i) => waitingStateOf(i) !== "dropped") ? (
          <UnfiledIdeas ideas={(ideas.byArea.get("") || []).filter((i) => waitingStateOf(i) !== "dropped")} projects={projects} store={ideas} />
        ) : null}
        {projects.length ? (
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3 items-start">
            {projects.map((area) => (
              <AreaCard
                key={area._id}
                area={area}
                milestones={byArea.get(String(area._id)) || []}
                tasks={tasksByProject.get(String(area._id)) || []}
                onOpenArea={onOpenArea}
                ideaCount={ideas ? (ideas.byArea.get(String(area._id)) || []).filter((i) => waitingStateOf(i) === "inbox").length : 0}
                onIdea={ideas ? setIdeaArea : null}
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
      {ideaArea ? (
        <IdeaModal
          key={String(ideaArea._id)}
          area={ideaArea}
          onClose={() => setIdeaArea(null)}
          onSave={async (data, { start }) => {
            const idea = await ideas.add(ideaArea._id, data);
            if (!start) toast.success(`Saved to the Inbox of ${ideaArea.name}.`);
            return idea;
          }}
          onStart={(idea) => onStartIdea(ideaArea, idea)}
        />
      ) : null}
    </div>
  );
}
