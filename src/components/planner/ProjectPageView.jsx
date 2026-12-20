"use client";

// Area page: a compact header (name, Studio pill, progress, dates), the
// area's goals in one strip, the Studio organization folded to one line,
// then one card per project holding its own progress AND its tasks. When
// the area is connected to a Studio organization and its projects have
// functions, the cards are grouped by function. Tasks outside a project
// close the list (their topic files them under a function when grouped).
// Tasks can be dragged from one card onto another.

import React, { useEffect, useMemo, useState } from "react";
import { motion, AnimatePresence } from "framer-motion";
import {
  AddTaskModal,
  IconChevron,
  IconDotsVertical,
  TaskRow,
  compareTasksByOrder,
} from "@/components/planner/TaskRow";
import {
  IconFlag,
  IconSparkle,
  MilestoneMeta,
  MilestoneToggle,
  ProgressBar,
  StatusPill,
} from "@/components/planner/MilestoneBits";
import { getProjectColorMeta } from "@/lib/projectColors";
import { Locked } from "@/components/access/Gate";
import { HelpTip } from "@/components/business/IdeaTasks";
import { StudioIcon, StudioPill, useStudioOrgs } from "@/components/planner/StudioAreaLink";
import { ProjectStepsDialog } from "@/components/planner/ProjectSteps";
import {
  FunctionChip,
  GoalChip,
  IconFunction,
  IconTarget,
  areaFunctions,
  orgOfArea,
} from "@/components/planner/ProjectLinks";
import { FUNCTIONS, functionName, functionsOf } from "@/lib/business/functions";
import { functionOfTopic } from "@/lib/business/topics";
import { goalProgress, goalsOfArea, compareGoals } from "@/lib/goals.mjs";
import {
  compareMilestones,
  formatDateRange,
  idOf,
  milestoneProgress,
  projectProgress,
} from "@/lib/milestones";

const TASKS_SHOWN = 6;
const STUDIO_OPEN_KEY = "pomo.areaStudioOpen";

/** A per-device on/off preference in localStorage. */
function useDevicePref(key, initial) {
  const [value, setValue] = useState(initial);
  useEffect(() => {
    try {
      const saved = window.localStorage.getItem(key);
      if (saved != null) setValue(saved === "1");
    } catch {}
  }, [key]);
  const set = (next) => {
    setValue(next);
    try {
      window.localStorage.setItem(key, next ? "1" : "0");
    } catch {}
  };
  return [value, set];
}

/* ── Header pieces ───────────────────────────────────── */

function GoalsStrip({ goals, projects, onOpenGoal, onNewGoal }) {
  return (
    <div className="flex items-center gap-2 min-w-0">
      <span className="inline-flex items-center gap-1 text-xs font-semibold text-fg-muted shrink-0">
        <IconTarget className="w-3.5 h-3.5 text-success" />
        Goals
        <HelpTip align="start">
          What this area is working towards. Projects serve a goal, and a goal&apos;s progress comes from the projects
          serving it. A goal with no project is ticked by hand.
        </HelpTip>
      </span>
      <div className="flex-1 min-w-0 flex items-center gap-1.5 overflow-x-auto py-0.5 [scrollbar-width:thin]">
        {goals.map((goal) => {
          const progress = goalProgress(goal, projects);
          return (
            <button
              key={goal._id}
              type="button"
              onClick={() => onOpenGoal?.(goal)}
              className={`shrink-0 max-w-64 inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs ${
                goal.completed || progress.percent === 100
                  ? "border-success/30 bg-success-soft text-success"
                  : "border-edge bg-surface-2 text-fg hover:bg-surface-hover"
              }`}
            >
              <span className="truncate">{goal.outcome}</span>
              {!progress.manual ? (
                <span className="tabular-nums text-fg-subtle shrink-0">
                  {progress.done}/{progress.total}
                </span>
              ) : goal.completed ? (
                <span aria-label="Done">✓</span>
              ) : null}
            </button>
          );
        })}
        {!goals.length ? <span className="text-xs text-fg-subtle shrink-0">No goals yet</span> : null}
        {onNewGoal ? (
          <button
            type="button"
            onClick={onNewGoal}
            className="shrink-0 text-xs font-medium text-primary hover:text-primary-hover px-1"
          >
            + Goal
          </button>
        ) : null}
      </div>
    </div>
  );
}

/** The Studio organization, folded to one line by default. */
function StudioStrip({ org, open, onToggle }) {
  const p = org.profile || {};
  const values = (Array.isArray(p.values) ? p.values : []).filter(Boolean);
  const functions = functionsOf(p.functions);
  const text = [
    ["Mission", p.mission],
    ["Vision", p.vision],
    ["Purpose", p.purpose],
    ["Description", p.description],
  ].filter(([, v]) => String(v || "").trim());
  const summary = p.mission || p.description || p.vision || "";

  return (
    <div className="border-t border-edge">
      <div className="flex items-center gap-2 px-4 py-2 min-w-0">
        <button
          type="button"
          onClick={onToggle}
          aria-expanded={open}
          className="flex-1 min-w-0 flex items-center gap-2 text-left text-xs"
        >
          <StudioIcon className="w-3.5 h-3.5 text-primary shrink-0" />
          <span className="font-semibold text-fg shrink-0">Movez-Studio</span>
          {p.industry ? <span className="text-fg-muted shrink-0 hidden sm:inline">· {p.industry}</span> : null}
          {summary && !open ? <span className="text-fg-subtle truncate min-w-0">· {summary}</span> : null}
          <span className="flex-1" />
          <IconChevron open={open} className="w-3.5 h-3.5 text-fg-subtle shrink-0" />
        </button>
        {org.url ? (
          <a
            href={org.url}
            target="_blank"
            rel="noopener noreferrer"
            className="text-xs font-medium text-primary hover:underline whitespace-nowrap shrink-0"
          >
            Open
          </a>
        ) : null}
      </div>
      <AnimatePresence initial={false}>
        {open ? (
          <motion.div
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: "auto", opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
            className="overflow-hidden"
          >
            {!text.length && !values.length && !functions.length && !p.industry ? (
              <p className="px-4 pb-3 text-sm text-fg-muted">Nothing filled in yet in Studio.</p>
            ) : (
              <div className="px-4 pb-3 grid gap-x-5 gap-y-2.5 sm:grid-cols-2 lg:grid-cols-3">
                {p.industry ? (
                  <div className="min-w-0 sm:hidden">
                    <p className="text-xs font-medium text-fg-subtle">Industry</p>
                    <p className="text-sm text-fg">{p.industry}</p>
                  </div>
                ) : null}
                {text.map(([label, value]) => (
                  <div key={label} className="min-w-0">
                    <p className="text-xs font-medium text-fg-subtle">{label}</p>
                    <p className="text-sm text-fg whitespace-pre-wrap line-clamp-4">{value}</p>
                  </div>
                ))}
                {values.length ? (
                  <div className="min-w-0">
                    <p className="text-xs font-medium text-fg-subtle">Values</p>
                    <div className="flex flex-wrap gap-1 mt-1">
                      {values.map((v) => (
                        <span key={v} className="rounded-full border border-edge bg-surface-2 px-2 py-0.5 text-[11px] text-fg-muted">
                          {v}
                        </span>
                      ))}
                    </div>
                  </div>
                ) : null}
                {functions.length ? (
                  <div className="min-w-0">
                    <p className="text-xs font-medium text-fg-subtle flex items-center gap-1.5">
                      Functions
                      <HelpTip align="start">
                        Core functions (highlighted) make and sell what the organization offers; the others support
                        them. Pick one on each project to group the projects by function.
                      </HelpTip>
                    </p>
                    <div className="flex flex-wrap gap-1 mt-1">
                      {functions.map((f) => (
                        <FunctionChip key={f.id} id={f.id} core={f.core} />
                      ))}
                    </div>
                  </div>
                ) : null}
              </div>
            )}
          </motion.div>
        ) : null}
      </AnimatePresence>
    </div>
  );
}

/* ── Project card: progress + its tasks ──────────────── */

function ProjectCard({
  area,
  milestone, // null for the tasks outside a project
  title,
  tasks,
  subtasksByParent,
  milestones,
  goals,
  coreFunctions,
  showFunction = true,
  handlers,
  canAdd = true,
  onAddTask,
  onSuggestTasks,
  onToggleComplete,
  onManage,
  onOpenGoal,
  onOpenSteps,
}) {
  const done = milestone?.status === "completed";
  const [open, setOpen] = useState(!done);
  const [showAll, setShowAll] = useState(false);
  const [completedOpen, setCompletedOpen] = useState(false);
  const [dragOver, setDragOver] = useState(false);
  const active = tasks.filter((t) => !t.completed);
  const completed = tasks.filter((t) => t.completed);
  const shown = showAll ? active : active.slice(0, TASKS_SHOWN);
  const progress = milestone ? milestoneProgress(milestone, tasks) : null;
  const goal = milestone?.servesGoal ? goals.find((g) => String(g._id) === String(idOf(milestone.servesGoal))) : null;
  const milestoneId = milestone ? String(milestone._id) : null;

  useEffect(() => {
    if (done) setOpen(false);
  }, [done]);

  const row = (t, full = true) => (
    <TaskRow
      key={t._id}
      task={t}
      subtasks={subtasksByParent.get(String(t._id)) || []}
      onToggle={handlers.onToggleTask}
      onCreateSubtask={(parent, text) => handlers.onCreateSubtask(area, parent, text)}
      onDeleteTask={handlers.onDeleteTask}
      onRenameTask={handlers.onRenameTask}
      {...(full
        ? {
            onMoveTask: handlers.onMoveTask,
            onSetScheduledDate: handlers.onSetScheduledDate,
            onSetDates: handlers.onSetTaskDates,
            onSetMilestone: handlers.onSetTaskMilestone,
            milestones,
            projectId: area._id,
            scheduledForLater: !!t.scheduledForLater,
          }
        : {})}
    />
  );

  return (
    <section
      className={`rounded-2xl border bg-surface transition-colors ${
        dragOver ? "border-primary bg-primary-soft/40" : "border-edge"
      }`}
      onDragOver={(e) => {
        if (!canAdd) return;
        e.preventDefault();
        e.dataTransfer.dropEffect = "move";
        if (!dragOver) setDragOver(true);
      }}
      onDragLeave={(e) => {
        if (e.currentTarget.contains(e.relatedTarget)) return;
        setDragOver(false);
      }}
      onDrop={(e) => {
        if (!canAdd) return;
        e.preventDefault();
        setDragOver(false);
        const draggedId = e.dataTransfer.getData("text/plain");
        if (!draggedId || draggedId.includes(":")) return;
        handlers.onDropTask(draggedId, milestoneId);
      }}
    >
      {/* Card head: one line, then chips + progress */}
      <div className="px-3 pt-2.5 pb-2">
        <div className="flex items-center gap-2 min-w-0">
          {milestone ? (
            <MilestoneToggle completed={done} onToggle={() => onToggleComplete(milestone)} />
          ) : (
            <IconFlag className="w-4 h-4 text-fg-subtle shrink-0" />
          )}
          <button
            type="button"
            onClick={() => setOpen((v) => !v)}
            aria-expanded={open}
            className={`flex-1 min-w-0 flex items-center gap-1.5 text-left text-sm font-semibold ${
              done ? "text-fg-subtle line-through" : "text-fg"
            }`}
          >
            <span className="truncate">{title}</span>
            <IconChevron open={open} className="w-3.5 h-3.5 text-fg-subtle shrink-0" />
          </button>
          {milestone?.kind === "quick" ? (
            <span className="shrink-0 rounded-full bg-surface-2 border border-edge px-2 py-0.5 text-[11px] font-medium text-fg-muted">Quick job</span>
          ) : null}
          {milestone ? <span className="hidden sm:inline-flex"><StatusPill status={milestone.status} /></span> : null}
          {milestone && onManage ? (
            <button
              type="button"
              className="text-fg-subtle hover:text-fg p-0.5 rounded shrink-0"
              aria-label={`Options for ${milestone.name}`}
              onClick={onManage}
            >
              <IconDotsVertical className="w-4 h-4" />
            </button>
          ) : (
            <span className="text-[11px] text-fg-subtle shrink-0">
              {active.length} open{completed.length ? ` · ${completed.length} done` : ""}
            </span>
          )}
        </div>
        {milestone ? (
          <>
            {(showFunction && milestone.businessFunction) || goal ? (
              <div className="flex flex-wrap items-center gap-1 mt-1.5 min-w-0">
                {showFunction ? (
                  <FunctionChip id={milestone.businessFunction} core={coreFunctions.has(milestone.businessFunction)} />
                ) : null}
                <GoalChip goal={goal} onClick={onOpenGoal ? () => onOpenGoal(goal) : undefined} />
              </div>
            ) : null}
            <div className="flex items-center gap-2 mt-1.5">
              <ProgressBar percent={progress.percent} status={milestone.status} className="flex-1" />
              <span className="text-[10px] text-fg-subtle w-8 text-right tabular-nums">{progress.percent}%</span>
            </div>
            <MilestoneMeta milestone={milestone} progress={progress} className="mt-0.5" />
          </>
        ) : null}
      </div>

      <AnimatePresence initial={false}>
        {open ? (
          <motion.div
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: "auto", opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
            className="overflow-hidden"
          >
            <div className="border-t border-edge px-1.5 py-1.5">
              <div className="space-y-0.5">
                {shown.length ? (
                  shown.map((t) => row(t))
                ) : (
                  <div className="px-3 py-1.5 text-xs text-fg-subtle">
                    {milestone ? "No open tasks. Drop a task here to move it." : "No open tasks"}
                  </div>
                )}
              </div>
              {active.length > TASKS_SHOWN ? (
                <button
                  type="button"
                  className="w-full px-3 py-1 text-left text-xs text-fg-muted hover:text-fg"
                  onClick={() => setShowAll((v) => !v)}
                >
                  {showAll ? "Show fewer" : `Show all ${active.length} tasks`}
                </button>
              ) : null}
              <div className="flex items-center gap-3 px-3 pt-1 pb-0.5">
                {canAdd ? (
                  <button
                    type="button"
                    className="text-xs text-primary hover:text-primary-hover font-medium whitespace-nowrap"
                    onClick={() => onAddTask(milestone)}
                  >
                    + Add a task
                  </button>
                ) : null}
                {milestone ? (
                  <Locked feature="ai_project_planning">
                    <button
                      type="button"
                      className="inline-flex items-center gap-1 text-xs text-fg-muted hover:text-primary"
                      onClick={() => onSuggestTasks(milestone)}
                    >
                      <IconSparkle className="w-3.5 h-3.5" />
                      Suggest
                    </button>
                  </Locked>
                ) : null}
                {milestone && onOpenSteps ? (
                  <Locked feature="business">
                    <button
                      type="button"
                      className="text-xs font-medium text-fg-muted hover:text-primary whitespace-nowrap"
                      onClick={() => onOpenSteps(milestone)}
                    >
                      <span className="sm:hidden">Steps</span>
                      <span className="hidden sm:inline">
                        {milestone.kind === "quick" ? "Plan · Control" : "Plan · Schedule · Control"}
                      </span>
                    </button>
                  </Locked>
                ) : null}
                <span className="flex-1" />
                {completed.length ? (
                  <button
                    type="button"
                    className="inline-flex items-center gap-1 text-xs text-fg-muted hover:text-fg"
                    onClick={() => setCompletedOpen((v) => !v)}
                    aria-expanded={completedOpen}
                  >
                    {completed.length} done
                    <IconChevron open={completedOpen} className="w-3 h-3" />
                  </button>
                ) : null}
              </div>
              <AnimatePresence initial={false}>
                {completedOpen && completed.length ? (
                  <motion.div
                    initial={{ opacity: 0, height: 0 }}
                    animate={{ opacity: 1, height: "auto" }}
                    exit={{ opacity: 0, height: 0 }}
                    className="overflow-hidden"
                  >
                    {completed.map((t) => row(t, false))}
                  </motion.div>
                ) : null}
              </AnimatePresence>
            </div>
          </motion.div>
        ) : null}
      </AnimatePresence>
    </section>
  );
}

/* ── Page ────────────────────────────────────────────── */

export default function ProjectPageView({
  project,
  projects = [],
  milestones = [],
  tasks = [],
  goals = [],
  handlers,
  onSelectProject,
  onManage,
  onSuggestMilestones,
  onSuggestTasks,
  onAddTask,
  onUpdateMilestone,
  onUpdateProject,
  onStudioChange,
  onOpenGoal,
  onNewGoal,
  onRefresh,
}) {
  const studio = useStudioOrgs();
  const [stepsFor, setStepsFor] = useState(null); // milestone id
  const [studioOpen, setStudioOpen] = useDevicePref(STUDIO_OPEN_KEY, false);
  const [addTarget, setAddTarget] = useState(null); // { milestone } | null
  const [newTitle, setNewTitle] = useState("");
  const [newDate, setNewDate] = useState("");

  const sortedMilestones = useMemo(() => [...milestones].sort(compareMilestones), [milestones]);

  const { groups, subtasksByParent } = useMemo(() => {
    const children = new Map();
    for (const t of tasks) {
      if (!t.parentTask) continue;
      const key = idOf(t.parentTask);
      const list = children.get(key) || [];
      list.push(t);
      children.set(key, list);
    }
    for (const [k, list] of children.entries()) children.set(k, [...list].sort(compareTasksByOrder));
    const known = new Set(milestones.map((m) => String(m._id)));
    const byMilestone = new Map();
    for (const t of tasks) {
      if (t.parentTask) continue;
      const id = idOf(t.milestone);
      const key = id && known.has(id) ? id : "";
      const list = byMilestone.get(key) || [];
      list.push(t);
      byMilestone.set(key, list);
    }
    for (const [k, list] of byMilestone.entries()) byMilestone.set(k, [...list].sort(compareTasksByOrder));
    return { groups: byMilestone, subtasksByParent: children };
  }, [tasks, milestones]);

  if (!project) {
    return (
      <div className="h-full overflow-y-auto p-4 md:p-6">
        <div className="max-w-3xl mx-auto">
          <h2 className="text-base font-semibold text-fg mb-3">Pick an area</h2>
          {projects.length ? (
            <div className="grid gap-2 sm:grid-cols-2">
              {projects.map((p) => {
                const color = getProjectColorMeta(p.headerColor);
                return (
                  <button
                    key={p._id}
                    type="button"
                    onClick={() => onSelectProject?.(p)}
                    className={`text-left rounded-xl border bg-surface hover:bg-surface-hover px-3 py-2.5 ${color.borderClass}`}
                  >
                    <div className="flex items-center gap-2">
                      <span className={`w-2.5 h-2.5 rounded-full ${color.swatchClass}`} />
                      <span className="font-semibold text-fg truncate">{p.name}</span>
                    </div>
                    {p.description ? (
                      <div className="text-xs text-fg-muted mt-1 line-clamp-2">{p.description}</div>
                    ) : null}
                  </button>
                );
              })}
            </div>
          ) : (
            <div className="text-sm text-fg-muted">Create an area to start adding projects and tasks.</div>
          )}
        </div>
      </div>
    );
  }

  const color = getProjectColorMeta(project.headerColor);
  const overall = projectProgress(sortedMilestones, tasks);
  const doneMilestones = sortedMilestones.filter((m) => m.status === "completed").length;
  const openTasks = tasks.filter((t) => !t.parentTask && !t.completed).length;
  const projectRange = formatDateRange(project.startDate, project.endDate);
  const org = orgOfArea(project, studio);
  const orgFunctions = areaFunctions(project, studio);
  const coreFunctions = new Set(FUNCTIONS.filter((f) => f.core).map((f) => f.id));
  const areaGoals = goalsOfArea(goals, project._id).sort(
    (a, b) => Number(a.completed) - Number(b.completed) || compareGoals(a, b),
  );

  // Group by function once the area has an org and any project has a function.
  const byFunction = Boolean(org) && sortedMilestones.some((m) => m.businessFunction);
  const outside = groups.get("") || [];
  const sections = [];
  if (byFunction) {
    const order = [...orgFunctions.map((f) => f.id)];
    for (const m of sortedMilestones) if (m.businessFunction && !order.includes(m.businessFunction)) order.push(m.businessFunction);
    for (const fn of order) {
      const list = sortedMilestones.filter((m) => m.businessFunction === fn);
      const ongoing = outside.filter((t) => functionOfTopic(t.topic) === fn);
      if (list.length || ongoing.length) sections.push({ key: fn, fn, milestones: list, ongoing });
    }
    const rest = sortedMilestones.filter((m) => !m.businessFunction || !order.includes(m.businessFunction));
    const filed = new Set(sections.flatMap((s) => s.ongoing.map((t) => String(t._id))));
    sections.push({ key: "none", fn: null, milestones: rest, ongoing: outside.filter((t) => !filed.has(String(t._id))), outside: true });
  } else {
    sections.push({ key: "all", fn: null, milestones: sortedMilestones, ongoing: outside, outside: true });
  }

  const startAdd = (milestone) => {
    setNewTitle("");
    setNewDate("");
    setAddTarget({ milestone });
  };
  const cardProps = {
    area: project,
    subtasksByParent,
    milestones: sortedMilestones,
    goals,
    coreFunctions,
    showFunction: !byFunction,
    handlers,
    onAddTask: startAdd,
    onSuggestTasks,
    onOpenGoal,
    onOpenSteps: (m) => setStepsFor(String(m._id)),
    onToggleComplete: (ms) => onUpdateMilestone(ms, { status: ms.status === "completed" ? "active" : "completed" }),
  };
  const pill = (
    <StudioPill project={project} projects={projects} studio={studio} onUpdateProject={onUpdateProject} onMerged={onStudioChange} />
  );

  return (
    <div className="h-full overflow-y-auto">
      <div className="max-w-6xl mx-auto p-3 sm:p-4 md:p-6 space-y-4">
        {/* Area header */}
        <header className={`rounded-2xl border ${color.borderClass} bg-surface overflow-hidden`}>
          <div className={`px-4 py-2.5 ${color.headerClass} flex items-center gap-3`}>
            <div className="flex-1 min-w-0">
              <div className="flex items-center gap-2 min-w-0">
                <h2 className="text-lg font-semibold text-fg truncate">{project.name}</h2>
                <div className="hidden sm:block shrink-0 empty:hidden">{pill}</div>
              </div>
              {project.description ? (
                <p className="text-sm text-fg-muted truncate">{project.description}</p>
              ) : (
                <button type="button" className="text-xs text-fg-subtle hover:text-fg" onClick={() => onManage?.("project")}>
                  Add a description…
                </button>
              )}
            </div>
            <button
              type="button"
              className="text-fg-subtle hover:text-fg p-1 rounded-lg hover:bg-surface/50 shrink-0"
              aria-label="Area menu"
              onClick={() => onManage?.("project")}
            >
              <IconDotsVertical className="w-5 h-5" />
            </button>
          </div>
          <div className="sm:hidden px-4 pt-2 empty:hidden">{pill}</div>
          <div className="px-4 py-2 grid gap-x-6 gap-y-2 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.3fr)] items-center">
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-fg-muted min-w-0">
              <div className="flex items-center gap-2 min-w-[140px] flex-1">
                <ProgressBar percent={overall.percent} className="flex-1" />
                <span className="tabular-nums w-8 text-right">{overall.percent}%</span>
              </div>
              <span className="whitespace-nowrap">
                {sortedMilestones.length
                  ? `${doneMilestones}/${sortedMilestones.length} projects`
                  : `${overall.done}/${overall.total} tasks`}
                {sortedMilestones.length ? ` · ${openTasks} open tasks` : ""}
              </span>
              <button
                type="button"
                className={`whitespace-nowrap ${projectRange ? "hover:text-fg" : "text-fg-subtle hover:text-fg"}`}
                onClick={() => onManage?.("project")}
              >
                {projectRange || "Set dates…"}
              </button>
            </div>
            <GoalsStrip
              goals={areaGoals}
              projects={sortedMilestones}
              onOpenGoal={onOpenGoal}
              onNewGoal={onNewGoal ? () => onNewGoal(project) : null}
            />
          </div>
          {org ? <StudioStrip org={org} open={studioOpen} onToggle={() => setStudioOpen(!studioOpen)} /> : null}
        </header>

        {/* Projects, each with its tasks */}
        <section className="space-y-3">
          <div className="flex items-center gap-2">
            <h3 className="text-sm font-semibold text-fg">Projects</h3>
            <span className="text-xs text-fg-subtle">{sortedMilestones.length}</span>
            <div className="flex-1 h-px bg-edge" />
            <button type="button" className="text-xs font-medium text-fg-muted hover:text-fg" onClick={() => onManage?.("milestones")}>
              + Project
            </button>
            <Locked feature="ai_project_planning">
              <button
                type="button"
                className="inline-flex items-center gap-1 text-xs font-medium text-primary hover:text-primary-hover"
                onClick={onSuggestMilestones}
              >
                <IconSparkle className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">Suggest projects</span>
                <span className="sm:hidden">Suggest</span>
              </button>
            </Locked>
          </div>

          {!sortedMilestones.length ? (
            <div className="rounded-xl border border-dashed border-edge px-4 py-4 text-center text-sm text-fg-subtle">
              No projects yet. Add one, or let the AI suggest them for this area.
            </div>
          ) : null}

          {/* Masonry: two columns from lg. Grouped, each function group is one
              block (heading + its cards); otherwise each card is a block. */}
          <div className="columns-1 lg:columns-2 gap-3">
          {sections.map((section) => {
            const cards = [
              ...section.milestones.map((m) => (
                <ProjectCard
                  key={m._id}
                  {...cardProps}
                  milestone={m}
                  title={m.name}
                  tasks={groups.get(String(m._id)) || []}
                  onManage={() => onManage?.("milestones")}
                />
              )),
            ];
            if (section.fn && section.ongoing.length) {
              cards.push(
                <ProjectCard
                  key={`ongoing-${section.fn}`}
                  {...cardProps}
                  milestone={null}
                  title="Ongoing work"
                  tasks={section.ongoing}
                  canAdd={false}
                />,
              );
            }
            if (section.outside && (section.ongoing.length || !sortedMilestones.length || !byFunction)) {
              cards.push(
                <ProjectCard
                  key="outside"
                  {...cardProps}
                  milestone={null}
                  title="Outside a project"
                  tasks={section.ongoing}
                />,
              );
            }
            if (!cards.length) return null;
            if (!byFunction) {
              return cards.map((card) => (
                <div key={card.key} className="break-inside-avoid mb-3">{card}</div>
              ));
            }
            const heading = section.fn ? functionName(section.fn) || section.fn : "No function";
            return (
              <div key={section.key} className="break-inside-avoid mb-3 space-y-2">
                <h4 className="flex items-center gap-1.5 text-xs font-semibold text-fg-muted">
                  <IconFunction className={`w-3.5 h-3.5 ${coreFunctions.has(section.fn) ? "text-primary" : "text-fg-subtle"}`} />
                  {heading}
                  <span className="font-normal text-fg-subtle">{section.milestones.length || ""}</span>
                </h4>
                {cards}
              </div>
            );
          })}
          </div>
        </section>
      </div>

      <ProjectStepsDialog
        areaId={stepsFor ? String(project._id) : null}
        projectId={stepsFor}
        onClose={() => setStepsFor(null)}
        onChanged={onRefresh}
      />
      <AddTaskModal
        open={Boolean(addTarget)}
        projectName={project.name}
        milestoneName={addTarget?.milestone?.name || null}
        title={newTitle}
        setTitle={setNewTitle}
        date={newDate}
        setDate={setNewDate}
        onCancel={() => setAddTarget(null)}
        onSubmit={() => {
          const title = newTitle.trim();
          if (!title) return;
          onAddTask(project, title, newDate || null, addTarget?.milestone?._id || null);
          setAddTarget(null);
        }}
      />
    </div>
  );
}
