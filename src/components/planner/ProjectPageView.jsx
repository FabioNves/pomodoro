"use client";

// Area page: a compact header (name, Studio pill, progress, dates), the
// area's goals in one strip, the Studio organization folded to one line,
// then the projects with their tasks (AreaSplit: the projects on the left,
// the one picked on the right) and the area's Inbox of ideas not started
// yet ("+ Idea" writes one down; Start turns it into a project here). When the area is connected to a Studio
// organization and its projects have functions, they are grouped by
// function. Tasks outside a project close the list (their topic files them
// under a function when grouped). Tasks can be dragged from one project
// onto another.

import React, { useEffect, useMemo, useState } from "react";
import { motion, AnimatePresence } from "framer-motion";
import { IconChevron, IconDotsVertical } from "@/components/planner/TaskRow";
import { ProgressBar } from "@/components/planner/MilestoneBits";
import { getProjectColorMeta } from "@/lib/projectColors";
import { LIMITS } from "@/lib/business/phases";
import { HelpTip } from "@/components/business/IdeaTasks";
import { StudioIcon, StudioPill, useStudioOrgs } from "@/components/planner/StudioAreaLink";
import { ProjectStepsDialog } from "@/components/planner/ProjectSteps";
import AreaSplit from "@/components/planner/area/AreaSplit";
import { ProcessesStrip, useStudioProcesses } from "@/components/planner/StudioProcesses";
import { StudioRoutinesStrip } from "@/components/planner/StudioChecks";
import { groupAreaTasks, studioWorkOf } from "@/components/planner/area/AreaParts";
import { IconArea, IconProject, areaText } from "@/components/areas/AreaIcons";
import ProjectFormModal from "@/components/planner/area/ProjectFormModal";
import IdeaModal from "@/components/planner/area/IdeaModal";
import { FunctionChip, IconTarget, areaFunctions, orgOfArea } from "@/components/planner/ProjectLinks";
import { FUNCTIONS, functionsOf } from "@/lib/business/functions";
import { functionOfTopic } from "@/lib/business/topics";
import { goalProgress, goalsOfArea, compareGoals, progressText } from "@/lib/goals.mjs";
import { compareMilestones, formatDateRange, idOf, projectProgress } from "@/lib/milestones";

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
          serving it, or from its number when it has one (a target like 500 paying users). A goal with neither is
          ticked by hand.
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
                  {progress.measure ? progressText({ ...progress, measure: { ...progress.measure, label: "" } }) : `${progress.done}/${progress.total}`}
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
  onCreateMilestone,
  ideas = [], // this area's ideas not started yet
  ideaActions = null, // useAreaIdeas(), or null without the ideas feature
  startIdea = null, // an idea saved with "Start project" on the overview: opens its form
  onStartIdeaOpened,
  planDates = null, // usePlanDates(): when each project is likely done
  onOpenPlan,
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
  const [picked, setPicked] = useState(null); // the project on the right
  // The project form: { milestone } | { idea, tasks, kind }. An idea started from
  // the "+ Idea" window was asked for as a project; when no more projects
  // fit at the moment it opens as a quick job, and says why.
  const startForm = (idea) => ({ idea, tasks: idea.tasks, kind: ideaActions?.full ? "quick" : "project" });
  const [form, setForm] = useState(() =>
    startIdea && project && String(startIdea.area) === String(project._id) ? startForm(startIdea) : null,
  );
  useEffect(() => {
    if (startIdea && project) onStartIdeaOpened?.();
    // Once per area page: the form above already holds the idea.
  }, []);
  const [ideaOpen, setIdeaOpen] = useState(false); // "+ Idea"

  const sortedMilestones = useMemo(() => [...milestones].sort(compareMilestones), [milestones]);

  const { groups, subtasksByParent } = useMemo(() => groupAreaTasks(tasks, milestones), [tasks, milestones]);

  // Studio work tied to each project (movez-studio status feed → orgs[].linked), by project id.
  // Before the early return below: hooks must run on every render.
  const studioWork = useMemo(() => studioWorkOf(project ? orgOfArea(project, studio) : null), [project, studio]);
  // Studio processes the area's org runs (read only; sample data for admins during the UI round).
  const processes = useStudioProcesses(project, project ? orgOfArea(project, studio) : null);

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
                      <IconArea className={`w-4 h-4 shrink-0 ${areaText(p.headerColor)}`} />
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

  // What AreaSplit draws (see AreaParts).
  const page = {
    area: project,
    byFunction,
    milestones: sortedMilestones,
    subtasksByParent,
    studioWork,
    processes,
    coreFunctions,
    goalOf: (m) => (m.servesGoal ? goals.find((g) => String(g._id) === String(idOf(m.servesGoal))) || null : null),
    handlers,
    onQuickAdd: (milestone, title) => onAddTask(project, title, null, milestone?._id || null),
    onSetStatus: (milestone, status) => onUpdateMilestone(milestone, { status }),
    onToggleComplete: (ms) => onUpdateMilestone(ms, { status: ms.status === "completed" ? "active" : "completed" }),
    onEditProject: (milestone) => setForm({ milestone }),
    onNewProject: () => setForm({ milestone: null }),
    ideas: ideaActions ? ideas : [],
    ideasFull: Boolean(ideaActions?.full),
    ideaActions: ideaActions
      ? {
          save: ideaActions.save,
          remove: ideaActions.remove,
          onStart: (idea, ideaTasks, kind) => setForm({ idea, tasks: ideaTasks, kind }),
        }
      : null,
    onManageAll: () => onManage?.("milestones"),
    onSuggestTasks,
    likelyOf: (m) => planDates?.get(String(m._id)) || null,
    onOpenPlan,
    onOpenGoal,
    onOpenSteps: (m) => setStepsFor(String(m._id)),
    sections: sections.map((section) => {
      const items = section.milestones.map((m) => ({
        key: String(m._id),
        milestone: m,
        title: m.name,
        tasks: groups.get(String(m._id)) || [],
        canAdd: true,
      }));
      if (section.fn && section.ongoing.length) {
        items.push({ key: `ongoing-${section.fn}`, milestone: null, title: "Ongoing work", tasks: section.ongoing, canAdd: false });
      }
      if (section.outside) {
        items.push({ key: "outside", milestone: null, title: "Outside a project", tasks: section.ongoing, canAdd: true });
      }
      return { key: section.key, fn: section.fn, items };
    }),
  };
  const pill = (
    <StudioPill project={project} projects={projects} studio={studio} onUpdateProject={onUpdateProject} onMerged={onStudioChange} />
  );

  return (
    <div className="h-full overflow-y-auto">
      <div className="max-w-7xl mx-auto p-3 sm:p-4 md:p-6 space-y-4">
        {/* Area header */}
        <header className={`rounded-2xl border ${color.borderClass} bg-surface overflow-hidden`}>
          <div className={`px-4 py-2.5 ${color.headerClass} flex items-center gap-3`}>
            <div className="flex-1 min-w-0">
              <div className="flex items-center gap-2 min-w-0">
                <IconArea className={`w-5 h-5 shrink-0 ${color.textClass}`} />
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
          <ProcessesStrip processes={processes} onChanged={studio.reload} />
          <StudioRoutinesStrip org={org} onChanged={studio.reload} />
        </header>

        {/* Projects, each with its tasks */}
        <section className="space-y-3">
          <div className="flex items-center gap-2">
            <IconProject className={`w-4 h-4 shrink-0 ${color.textClass}`} />
            <h3 className="text-sm font-semibold text-fg">Projects</h3>
            <span className="text-xs text-fg-subtle">{sortedMilestones.length}</span>
            <div className="flex-1 h-px bg-edge" />
            {ideaActions ? (
              <button
                type="button"
                className="shrink-0 whitespace-nowrap rounded-lg border border-edge bg-surface px-2.5 py-1 text-xs font-medium text-fg hover:bg-surface-hover"
                onClick={() => setIdeaOpen(true)}
              >
                + Idea
              </button>
            ) : null}
            <button
              type="button"
              className="shrink-0 whitespace-nowrap rounded-lg bg-primary px-2.5 py-1 text-xs font-medium text-primary-fg hover:bg-primary-hover"
              onClick={page.onNewProject}
            >
              + Project
            </button>
          </div>

          {!sortedMilestones.length ? (
            <div className="rounded-xl border border-dashed border-edge px-4 py-4 text-center text-sm text-fg-subtle">
              No projects yet. Add one, or let the AI suggest them for this area.
            </div>
          ) : null}

          {/* The split follows the width it gets (the section menu takes some of the screen). */}
          <div className="@container">
            <AreaSplit page={page} picked={picked} onPick={setPicked} />
          </div>
        </section>
      </div>

      <ProjectFormModal
        open={Boolean(form)}
        milestone={form?.milestone || null}
        initial={
          form?.idea
            ? { key: form.idea.id, name: form.idea.title.slice(0, 80), description: (form.idea.notes || "").slice(0, 500), kind: form.kind }
            : null
        }
        title={form?.idea ? "Start the idea" : null}
        submitLabel={form?.idea ? "Start" : null}
        note={
          form?.idea && ideaActions?.full
            ? `${LIMITS.wipIdeas} projects started from ideas still have open work, so this can only start as a quick job for now. Close this to keep it in the Inbox.`
            : null
        }
        onSuggest={onSuggestMilestones}
        area={project}
        functions={orgFunctions}
        goals={goals}
        onClose={() => setForm(null)}
        onSave={async (data) => {
          if (form?.milestone) return onUpdateMilestone(form.milestone, data);
          if (form?.idea) {
            const id = await ideaActions.start(form.idea, form.tasks, data);
            setPicked(String(id)); // the new project opens, with the idea's tasks
            return id;
          }
          const created = await onCreateMilestone(data);
          if (created?._id) setPicked(String(created._id)); // opened, ready for its tasks
          return created;
        }}
      />
      {ideaOpen ? (
        <IdeaModal
          area={project}
          onClose={() => setIdeaOpen(false)}
          onSave={async (data) => {
            const idea = await ideaActions.add(project._id, data);
            setPicked(`idea-${idea.id}`);
            return idea;
          }}
          onStart={(idea) => setForm(startForm(idea))}
        />
      ) : null}
      <ProjectStepsDialog
        areaId={stepsFor ? String(project._id) : null}
        projectId={stepsFor}
        onClose={() => setStepsFor(null)}
        onChanged={onRefresh}
      />
    </div>
  );
}
