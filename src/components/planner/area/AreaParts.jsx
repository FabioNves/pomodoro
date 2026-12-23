"use client";

// Pieces of the area page's projects (AreaSplit): the status picker, the drop target, a project's chips and `ProjectTasks`, the
// list of a project's tasks with its quick add.
//
// They take the `page` object built in ProjectPageView:
//   area, sections, byFunction, milestones, subtasksByParent, studioWork,
//   coreFunctions, goalOf, handlers, and the actions (onQuickAdd, onSetStatus,
//   onToggleComplete, onEditProject, onManageAll, onSuggestTasks,
//   onOpenGoal, onOpenSteps, onOpenPlan) and likelyOf(milestone).
// A section is { key, fn, items }; an item is { key, milestone | null, title,
// tasks, canAdd } (no milestone: work outside a project).

import React, { useEffect, useRef, useState } from "react";
import { IconChevron, IconDotsVertical, IconPlus, TaskRow, compareTasksByOrder } from "@/components/planner/TaskRow";
import { IconSparkle } from "@/components/planner/MilestoneBits";
import { PopoverMenu } from "@/components/notebook/notebookUi";
import { SmallDropdown, STATUS_OPTIONS } from "@/components/planner/ProjectManageModal";
import { FunctionChip, GoalChip, IconFunction } from "@/components/planner/ProjectLinks";
import { StudioIcon } from "@/components/planner/StudioAreaLink";
import { Locked } from "@/components/access/Gate";
import { shortDate } from "@/lib/business/dates";
import { functionName } from "@/lib/business/functions";
import { daysUntil, formatDateRange, idOf, milestoneProgress } from "@/lib/milestones";

const TASKS_SHOWN = 8;

/**
 * An area's tasks sorted for the page: `groups` = top-level tasks by project
 * id ("" for outside a project, or a project not in `milestones`),
 * `subtasksByParent` = subtasks by their parent's id.
 */
export function groupAreaTasks(tasks, milestones) {
  const children = new Map();
  const groups = new Map();
  const known = new Set(milestones.map((m) => String(m._id)));
  const push = (map, key, t) => {
    const list = map.get(key) || [];
    list.push(t);
    map.set(key, list);
  };
  for (const t of tasks) {
    if (t.parentTask) push(children, idOf(t.parentTask), t);
    else {
      const id = idOf(t.milestone);
      push(groups, id && known.has(id) ? id : "", t);
    }
  }
  for (const map of [children, groups]) for (const [k, list] of map.entries()) map.set(k, [...list].sort(compareTasksByOrder));
  return { groups, subtasksByParent: children };
}

/** Studio work tied to each project (the org's `linked`), by project id. */
export function studioWorkOf(org) {
  const map = new Map();
  for (const w of org?.linked || []) {
    const key = String(w.project?.id || "");
    if (!key) continue;
    if (!map.has(key)) map.set(key, []);
    map.get(key).push(w);
  }
  return map;
}

export const isDone = (item) => item.milestone?.status === "completed";
export const openTasksOf = (item) => item.tasks.filter((t) => !t.completed);

/** Progress of an item: a project's own, or the share of its tasks done. */
export function progressOf(item) {
  if (item.milestone) return milestoneProgress(item.milestone, item.tasks);
  const total = item.tasks.length;
  const done = item.tasks.filter((t) => t.completed).length;
  return { total, done, percent: total ? Math.round((done / total) * 100) : 0 };
}

/** { text, overdue } for a project's end: "5d left", "Due today", "3d overdue". */
export function dueOf(milestone) {
  const days = milestone && milestone.status !== "completed" ? daysUntil(milestone.endDate) : null;
  if (days === null) return null;
  return { text: days < 0 ? `${-days}d overdue` : days === 0 ? "Due today" : `${days}d left`, overdue: days < 0 };
}

export function StatusSelect({ milestone, onSetStatus, align = "end" }) {
  return (
    <SmallDropdown
      value={milestone.status || "planned"}
      options={STATUS_OPTIONS}
      onChange={(status) => onSetStatus(milestone, status)}
      menuLabel="Status"
      align={align}
    />
  );
}

export function ProjectMenu({ milestone, page, className = "" }) {
  const done = milestone.status === "completed";
  return (
    <PopoverMenu
      label={`Options for ${milestone.name}`}
      trigger={<IconDotsVertical className="w-4 h-4" />}
      className={`shrink-0 p-1 rounded-md text-fg-subtle hover:text-fg hover:bg-surface-hover ${className}`}
      items={[
        { label: "Edit project…", onClick: () => page.onEditProject(milestone) },
        { label: done ? "Reopen project" : "Mark as completed", onClick: () => page.onToggleComplete(milestone) },
        { divider: true },
        { label: "Reorder or delete…", onClick: page.onManageAll },
      ]}
    />
  );
}

/** Function, goal and quick-job chips of a project (nothing when it has none). */
export function ProjectChips({ milestone, page, showFunction = true, showGoal = true, className = "" }) {
  const goal = showGoal ? page.goalOf(milestone) : null;
  const fn = showFunction && functionName(milestone.businessFunction) ? milestone.businessFunction : null;
  const quick = milestone.kind === "quick";
  if (!goal && !fn && !quick) return null;
  return (
    <div className={`flex flex-wrap items-center gap-1 min-w-0 ${className}`}>
      {quick ? (
        <span className="shrink-0 rounded-full bg-surface-2 border border-edge px-2 py-0.5 text-[11px] font-medium text-fg-muted">Quick job</span>
      ) : null}
      {fn ? <FunctionChip id={fn} core={page.coreFunctions.has(fn)} /> : null}
      <GoalChip goal={goal} onClick={goal && page.onOpenGoal ? () => page.onOpenGoal(goal) : undefined} />
    </div>
  );
}

/** "Oct 1 – Oct 15 · 5d left" of a project, the part that is late in red. */
export function ProjectDates({ milestone, className = "" }) {
  const range = formatDateRange(milestone.startDate, milestone.endDate);
  const due = dueOf(milestone);
  if (!range && !due) return null;
  return (
    <span className={`text-xs text-fg-subtle whitespace-nowrap ${className}`}>
      {range}
      {due ? (
        <span className={due.overdue ? "text-danger" : ""}>
          {range ? " · " : ""}
          {due.text}
        </span>
      ) : null}
    </span>
  );
}

/** "Likely done 14 Jan · you said 6 Jan": the Plan's date beside the one typed; opens the Plan on this area. */
export function LikelyDone({ milestone, page }) {
  const likely = milestone.status === "completed" ? null : page.likelyOf(milestone);
  if (!likely) return null;
  const said = milestone.endDate ? new Date(milestone.endDate).toISOString().slice(0, 10) : null;
  const late = Boolean(said) && likely.day > said;
  return (
    <button
      type="button"
      onClick={page.onOpenPlan}
      className="mt-1.5 inline-flex flex-wrap items-center gap-x-1 text-left text-xs text-fg-muted hover:text-fg"
    >
      <span className={`font-medium ${late ? "text-warning" : ""}`}>Likely done {shortDate(likely.day)}</span>
      {said ? <span>· {late ? `you said ${shortDate(said)}` : `in time for ${shortDate(said)}`}</span> : null}
      {likely.missing ? (
        <span>
          · {likely.missing} task{likely.missing === 1 ? "" : "s"} without time
        </span>
      ) : null}
    </button>
  );
}

/** The function a group of projects belongs to. */
export function SectionHeading({ section, page, className = "" }) {
  return (
    <h4 className={`flex items-center gap-1.5 text-xs font-semibold text-fg-muted ${className}`}>
      <IconFunction className={`w-3.5 h-3.5 shrink-0 ${page.coreFunctions.has(section.fn) ? "text-primary" : "text-fg-subtle"}`} />
      <span className="truncate">{section.fn ? functionName(section.fn) || section.fn : "No function"}</span>
    </h4>
  );
}

/** Studio work tied to this project (a campaign or an agent job picked it in movez-studio), as small links. */
const STUDIO_KIND = { campaign: "Campaign", job: "Agent job" };
export function StudioWork({ items }) {
  if (!items?.length) return null;
  const done = items.filter((w) => w.done).length;
  return (
    <div className="flex flex-wrap items-center gap-1 mt-1.5 min-w-0">
      <span className="inline-flex items-center gap-1 text-[11px] text-fg-muted shrink-0">
        <StudioIcon className="w-3 h-3 text-primary" />
        <span className="tabular-nums">
          {done}/{items.length} done in Studio
        </span>
      </span>
      {items.slice(0, 4).map((w) => (
        <a
          key={`${w.kind}-${w.id}`}
          href={w.url}
          target="_blank"
          rel="noopener noreferrer"
          aria-label={`${STUDIO_KIND[w.kind] || "Studio work"}: ${w.title}, ${w.done ? "done" : w.status}`}
          className="inline-flex items-center gap-1 max-w-44 min-w-0 rounded-full border border-edge bg-surface-2 px-2 py-0.5 text-[11px] text-fg-muted hover:text-fg hover:border-edge-strong"
        >
          <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${w.done ? "bg-success" : "bg-primary"}`} aria-hidden="true" />
          <span className={`truncate ${w.done ? "line-through" : ""}`}>{w.title}</span>
        </a>
      ))}
      {items.length > 4 ? <span className="text-[11px] text-fg-subtle">+{items.length - 4}</span> : null}
    </div>
  );
}

/** Make an element take a dragged task: it joins the item's project. */
export function useTaskDrop(item, page) {
  const [over, setOver] = useState(false);
  if (!item.canAdd) return { over: false, dropProps: {} };
  return {
    over,
    dropProps: {
      onDragOver: (e) => {
        e.preventDefault();
        e.dataTransfer.dropEffect = "move";
        if (!over) setOver(true);
      },
      onDragLeave: (e) => {
        if (!e.currentTarget.contains(e.relatedTarget)) setOver(false);
      },
      // Capture: a drop on a task row is handled (and stopped) by the row.
      onDropCapture: () => setOver(false),
      onDrop: (e) => {
        e.preventDefault();
        const id = e.dataTransfer.getData("text/plain");
        if (id && !id.includes(":")) page.handlers.onDropTask(id, item.milestone ? String(item.milestone._id) : null);
      },
    },
  };
}

/** Type a title, Enter adds it to the project and keeps the cursor here. */
function QuickAdd({ item, page }) {
  const [title, setTitle] = useState("");
  const submit = async (e) => {
    e.preventDefault();
    const text = title.trim();
    if (!text) return;
    setTitle("");
    const created = await page.onQuickAdd(item.milestone, text);
    if (!created) setTitle((now) => now || text);
  };
  return (
    <form
      onSubmit={submit}
      className="flex-1 min-w-32 flex items-center gap-2 rounded-lg px-2 py-1 text-fg-subtle focus-within:bg-surface-hover"
    >
      <IconPlus className="w-4 h-4 mx-0.5 shrink-0" />
      <input
        value={title}
        onChange={(e) => setTitle(e.target.value)}
        placeholder="Add a task"
        aria-label={`Add a task to ${item.title}`}
        maxLength={200}
        className="flex-1 min-w-0 bg-transparent text-sm text-fg outline-none placeholder:text-fg-subtle"
      />
      {title.trim() ? (
        <button type="submit" className="shrink-0 text-xs font-medium text-primary hover:text-primary-hover">
          Add
        </button>
      ) : null}
    </form>
  );
}

/**
 * The tasks of one item: open ones, a quick add, the AI and planning
 * actions, and the finished ones folded.
 */
export function ProjectTasks({ item, page, shown = TASKS_SHOWN, highlight = null }) {
  const { milestone, canAdd } = item;
  const open = openTasksOf(item);
  // `highlight`: a task to point out (opened from the Timeline), scrolled to.
  const [showAll, setShowAll] = useState(() => open.findIndex((t) => String(t._id) === highlight) >= shown);
  const [doneOpen, setDoneOpen] = useState(() => item.tasks.some((t) => t.completed && String(t._id) === highlight));
  const marked = useRef(null);
  useEffect(() => {
    marked.current?.scrollIntoView({ block: "center" });
    // Once, when the window opens on it.
  }, []);
  const done = item.tasks.filter((t) => t.completed);
  const list = showAll ? open : open.slice(0, shown);
  const h = page.handlers;
  const milestoneId = milestone ? String(milestone._id) : null;

  const row = (task, full = true) =>
    String(task._id) === highlight ? (
      <div key={task._id} ref={marked} className="rounded-lg ring-2 ring-primary/50 bg-primary-soft/40">
        {taskRow(task, full)}
      </div>
    ) : (
      taskRow(task, full)
    );
  const taskRow = (task, full = true) => (
      <TaskRow
        key={task._id}
        task={task}
        subtasks={page.subtasksByParent.get(String(task._id)) || []}
        onToggle={h.onToggleTask}
        onCreateSubtask={(parent, text) => h.onCreateSubtask(page.area, parent, text)}
        onDeleteTask={h.onDeleteTask}
        onRenameTask={h.onRenameTask}
        {...(full
          ? {
              onMoveTask: (move) => h.onMoveTask(canAdd ? { ...move, toMilestoneId: milestoneId } : move),
              onSetScheduledDate: h.onSetScheduledDate,
              onSetDates: h.onSetTaskDates,
              onSetMilestone: h.onSetTaskMilestone,
              milestones: page.milestones,
              projectId: page.area._id,
              scheduledForLater: !!task.scheduledForLater,
            }
          : {})}
      />
  );

  return (
    <div className="min-w-0">
      <div className="space-y-0.5">
        {list.map((t) => row(t))}
        {!open.length ? (
          <p className="px-2 py-1.5 text-xs text-fg-subtle">{done.length ? "All tasks done." : "No tasks yet."}</p>
        ) : null}
      </div>
      {open.length > shown ? (
        <button type="button" className="px-2 py-1 text-xs text-fg-muted hover:text-fg" onClick={() => setShowAll((v) => !v)}>
          {showAll ? "Show fewer" : `Show all ${open.length} tasks`}
        </button>
      ) : null}
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1 pt-1">
        {canAdd ? <QuickAdd item={item} page={page} /> : null}
        {milestone ? (
          <Locked feature="ai_project_planning">
            <button
              type="button"
              className="inline-flex items-center gap-1 px-2 py-1 text-xs text-fg-muted hover:text-primary"
              onClick={() => page.onSuggestTasks(milestone)}
            >
              <IconSparkle className="w-3.5 h-3.5" />
              Suggest
            </button>
          </Locked>
        ) : null}
        {milestone ? (
          <Locked feature="business">
            <button
              type="button"
              className="px-2 py-1 text-xs font-medium text-fg-muted hover:text-primary whitespace-nowrap"
              onClick={() => page.onOpenSteps(milestone)}
            >
              {milestone.kind === "quick" ? "Plan · Control" : "Plan · Schedule · Control"}
            </button>
          </Locked>
        ) : null}
        {done.length ? (
          <button
            type="button"
            className="ml-auto inline-flex items-center gap-1 px-2 py-1 text-xs text-fg-muted hover:text-fg"
            onClick={() => setDoneOpen((v) => !v)}
            aria-expanded={doneOpen}
          >
            {done.length} done
            <IconChevron open={doneOpen} className="w-3 h-3" />
          </button>
        ) : null}
      </div>
      {doneOpen && done.length ? <div className="pt-1 space-y-0.5">{done.map((t) => row(t, false))}</div> : null}
    </div>
  );
}
