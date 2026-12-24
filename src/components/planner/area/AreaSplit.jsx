"use client";

// Area page: the projects on the left, the one picked on the right with all
// its tasks. A task dropped on a project in the list joins it. On top of the
// list, folded, the area's Inbox: ideas written down and not started yet
// (Later and Dropped folded inside it); an idea opens on the right too
// (IdeaPane). In a narrow space (a phone) the list comes first and a project
// or idea opens over it, with a way back.

import React, { useState } from "react";
import { IconChevron } from "@/components/planner/TaskRow";
import { MilestoneToggle, ProgressBar } from "@/components/planner/MilestoneBits";
import { IconProject, IconTask, areaText } from "@/components/areas/AreaIcons";
import { IconBack, IconChevronRight, useFolded } from "@/components/notebook/notebookUi";
import IdeaPane, { IconBulb } from "@/components/planner/area/IdeaPane";
import { waitingStateOf } from "@/components/areas/useAreaIdeas";
import { ProcessBadge } from "@/components/planner/StudioProcesses";
import { formatHours, totalHours } from "@/lib/business/engine";
import { shortDate } from "@/lib/business/dates";
import {
  LikelyDone,
  ProjectChips,
  ProjectDates,
  ProjectMenu,
  ProjectTasks,
  SectionHeading,
  StatusSelect,
  StudioWork,
  dueOf,
  isDone,
  openTasksOf,
  progressOf,
  useTaskDrop,
} from "@/components/planner/area/AreaParts";

function ProjectLine({ item, page, active, onPick }) {
  const { over, dropProps } = useTaskDrop(item, page);
  const open = openTasksOf(item).length;
  const due = dueOf(item.milestone);
  const done = isDone(item);
  const percent = item.milestone ? progressOf(item).percent : 0;
  const look = over
    ? "bg-primary-soft ring-1 ring-primary"
    : active
      ? "hover:bg-surface-hover @2xl:bg-primary-soft @2xl:hover:bg-primary-soft"
      : "hover:bg-surface-hover";
  return (
    <button
      type="button"
      onClick={onPick}
      aria-current={active ? "true" : undefined}
      {...dropProps}
      className={`w-full flex items-center gap-2.5 rounded-xl px-2.5 py-2 text-left transition-colors ${look}`}
    >
      {/* A project is its folder in the area's colour; outside a project, tasks. */}
      <span className="w-[26px] flex justify-center shrink-0">
        {item.milestone ? (
          <IconProject className={`w-[18px] h-[18px] ${done ? "text-success" : areaText(page.area.headerColor)}`} />
        ) : (
          <IconTask className="w-[18px] h-[18px] text-fg-subtle" />
        )}
      </span>
      <span className="flex-1 min-w-0">
        <span className={`block truncate text-sm font-medium ${done ? "text-fg-subtle line-through" : "text-fg"}`}>{item.title}</span>
        {!done ? (
          <span className="block truncate text-[11px] text-fg-subtle">
            {item.milestone && percent ? <span className="tabular-nums">{percent}% · </span> : null}
            {open ? `${open} open` : "No open tasks"}
            {due ? <span className={due.overdue ? "text-danger" : ""}> · {due.text}</span> : null}
          </span>
        ) : null}
      </span>
      <IconChevronRight className="@2xl:hidden w-4 h-4 shrink-0 text-fg-subtle" />
    </button>
  );
}

const ideaKey = (idea) => `idea-${idea.id}`;

function IdeaLine({ idea, active, onPick }) {
  const state = waitingStateOf(idea);
  const tasks = idea.tasks || [];
  const hours = totalHours(tasks).expected;
  const meta =
    state === "later"
      ? `Back on ${shortDate(idea.revisitOn)}`
      : tasks.length
        ? `${tasks.length} task${tasks.length === 1 ? "" : "s"}${hours ? ` · ~${formatHours(hours)}` : ""}`
        : "No tasks yet";
  return (
    <button
      type="button"
      onClick={onPick}
      aria-current={active ? "true" : undefined}
      className={`w-full flex items-center gap-2.5 rounded-xl px-2.5 py-1.5 text-left transition-colors ${
        active ? "hover:bg-surface-hover @2xl:bg-primary-soft @2xl:hover:bg-primary-soft" : "hover:bg-surface-hover"
      }`}
    >
      <span className="w-[26px] flex justify-center shrink-0">
        <IconBulb className={`w-4 h-4 ${state === "inbox" ? "text-warning" : "text-fg-subtle"}`} />
      </span>
      <span className="flex-1 min-w-0">
        <span className={`block truncate text-sm ${state === "dropped" ? "text-fg-subtle line-through" : "text-fg"}`}>{idea.title}</span>
        {state !== "dropped" ? <span className="block truncate text-[11px] text-fg-subtle">{meta}</span> : null}
      </span>
      <IconChevronRight className="@2xl:hidden w-4 h-4 shrink-0 text-fg-subtle" />
    </button>
  );
}

/** A folded line inside the Inbox (Later, Dropped) with its ideas under it. */
function SubFold({ label, ideas, line }) {
  const [open, setOpen] = useState(false);
  if (!ideas.length) return null;
  return (
    <div>
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        className="w-full flex items-center gap-1 pl-[46px] pr-2.5 py-1 text-xs text-fg-muted hover:text-fg"
      >
        {label} · {ideas.length}
        <IconChevron open={open} className="w-3 h-3" />
      </button>
      {open ? ideas.map(line) : null}
    </div>
  );
}

/** The area's ideas not started yet: due ones, then Later and Dropped. */
function InboxGroup({ page, currentKey, onPick }) {
  const [folded, setFolded] = useFolded("pomo.areaInboxFolded", true);
  const ideas = page.ideas;
  const due = ideas.filter((i) => waitingStateOf(i) === "inbox");
  const later = ideas.filter((i) => waitingStateOf(i) === "later");
  const dropped = ideas.filter((i) => waitingStateOf(i) === "dropped");
  // An idea that is open on the right keeps the Inbox open.
  const open = !folded || ideas.some((i) => ideaKey(i) === currentKey);
  const line = (idea) => <IdeaLine key={idea.id} idea={idea} active={ideaKey(idea) === currentKey} onPick={() => onPick(ideaKey(idea))} />;
  return (
    <div className="pb-1.5 border-b border-edge">
      <button
        type="button"
        onClick={() => setFolded(open)}
        aria-expanded={open}
        className="w-full flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-semibold text-fg-muted hover:text-fg hover:bg-surface-hover"
      >
        <IconBulb className="w-3.5 h-3.5 text-warning" />
        Inbox
        <span className={`rounded-full px-1.5 tabular-nums ${due.length ? "bg-warning-soft text-warning" : "text-fg-subtle font-normal"}`}>{due.length}</span>
        <span className="flex-1" />
        <IconChevron open={open} className="w-3.5 h-3.5" />
      </button>
      {open ? (
        <div>
          {due.map(line)}
          {!due.length ? <p className="pl-[46px] pr-2.5 py-1 text-xs text-fg-subtle">Nothing waiting. Use + Idea to write one down.</p> : null}
          <SubFold label="Later" ideas={later} line={line} />
          <SubFold label="Dropped" ideas={dropped} line={line} />
        </div>
      ) : null}
    </div>
  );
}

/** One project and its tasks; also the Timeline's project window (no `onBack` there). */
export function ProjectPane({ item, page, onBack = null, highlight = null }) {
  const { milestone } = item;
  const progress = progressOf(item);
  const { over, dropProps } = useTaskDrop(item, page);
  return (
    <div {...dropProps} className={`h-full p-3 sm:p-5 ${over ? "bg-primary-soft/40" : ""}`}>
      {onBack ? (
        <button type="button" onClick={onBack} className="@2xl:hidden inline-flex items-center gap-1 pb-2 text-xs font-medium text-fg-muted hover:text-fg">
          <IconBack className="w-3.5 h-3.5" />
          All projects
        </button>
      ) : null}
      <div className="flex items-center gap-2.5 min-w-0">
        {milestone ? <MilestoneToggle completed={isDone(item)} onToggle={() => page.onToggleComplete(milestone)} /> : null}
        <h4 className={`flex-1 min-w-0 text-lg font-semibold leading-6 break-words ${isDone(item) ? "text-fg-subtle line-through" : "text-fg"}`}>
          {item.title}
        </h4>
        {milestone ? (
          <>
            <StatusSelect milestone={milestone} onSetStatus={page.onSetStatus} />
            <ProjectMenu milestone={milestone} page={page} />
          </>
        ) : null}
      </div>
      {milestone ? (
        <>
          {milestone.description ? <p className="mt-1 text-sm text-fg-muted whitespace-pre-wrap line-clamp-3">{milestone.description}</p> : null}
          <ProjectChips milestone={milestone} page={page} className="mt-2" />
          <StudioWork items={page.studioWork.get(String(milestone._id))} />
          {page.processes ? <ProcessBadge processes={page.processes} project={{ id: String(milestone._id), title: item.title }} /> : null}
          <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1">
            <ProgressBar percent={progress.percent} status={milestone.status} className="flex-1 min-w-32" />
            <span className="text-xs text-fg-muted tabular-nums whitespace-nowrap">
              {progress.total ? `${progress.done} of ${progress.total} done` : "No tasks yet"}
            </span>
            <ProjectDates milestone={milestone} />
          </div>
          <LikelyDone milestone={milestone} page={page} />
        </>
      ) : null}
      <div className="mt-3 pt-2 border-t border-edge">
        <ProjectTasks key={item.key} item={item} page={page} shown={20} highlight={highlight} />
      </div>
    </div>
  );
}

export default function AreaSplit({ page, picked, onPick }) {
  const [doneOpen, setDoneOpen] = useState(false);
  const all = page.sections.flatMap((s) => s.items);
  const done = all.filter(isDone);
  const pickedIdea = page.ideas.find((i) => ideaKey(i) === picked) || null;
  const chosen = pickedIdea || all.find((i) => i.key === picked) || null;
  // With room for both a project always shows; without, only once one is picked.
  const current = chosen || all.find((i) => !isDone(i)) || all[0];
  if (!current) return null;
  const currentKey = pickedIdea ? ideaKey(pickedIdea) : current.key;
  const line = (item) => (
    <ProjectLine key={item.key} item={item} page={page} active={item.key === currentKey} onPick={() => onPick(item.key)} />
  );

  return (
    <div className="rounded-2xl border border-edge bg-surface overflow-hidden @2xl:grid @2xl:grid-cols-[15rem_minmax(0,1fr)] @4xl:grid-cols-[19rem_minmax(0,1fr)] @2xl:min-h-[26rem]">
      <nav aria-label="Projects" className={`${chosen ? "hidden @2xl:block" : ""} bg-surface-2/50 @2xl:border-r border-edge p-2 space-y-2`}>
        {page.ideaActions ? <InboxGroup page={page} currentKey={currentKey} onPick={onPick} /> : null}
        {page.sections.map((section) => {
          const items = section.items.filter((i) => !isDone(i));
          if (!items.length) return null;
          return (
            <div key={section.key}>
              {page.byFunction ? <SectionHeading section={section} page={page} className="px-2.5 pt-1.5 pb-1" /> : null}
              {items.map(line)}
            </div>
          );
        })}
        {done.length ? (
          <div className="border-t border-edge pt-1.5">
            <button
              type="button"
              onClick={() => setDoneOpen((v) => !v)}
              aria-expanded={doneOpen}
              className="w-full flex items-center justify-between px-2.5 py-1 text-xs font-medium text-fg-muted hover:text-fg"
            >
              {done.length} completed
              <IconChevron open={doneOpen} className="w-3.5 h-3.5" />
            </button>
            {doneOpen ? done.map(line) : null}
          </div>
        ) : null}
      </nav>
      <div className={`${chosen ? "" : "hidden @2xl:block"} min-w-0`}>
        {pickedIdea ? (
          <IdeaPane key={pickedIdea.id} idea={pickedIdea} page={page} onBack={() => onPick(null)} />
        ) : (
          <ProjectPane item={current} page={page} onBack={() => onPick(null)} />
        )}
      </div>
    </div>
  );
}
