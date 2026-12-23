"use client";

// Areas, the first section of Operations (it used to be the planner's Areas
// tab). An area is a Planner `Project` (Lexis Hub, UniEuropeia, My tasks…);
// its projects are `ProjectMilestone`s and its work is Planner `Task`s, the
// same data the calendar's Tasks column and the timer use. Three views:
// Overview (every area with its projects), Plan (all of it over time: PlanApp
// with the business feature, else TimelineView with the typed dates only) and
// Area (one area's page, ProjectPageView). Query: ?section=areas
// &view=overview|plan|area&area=<id> (no view = Overview; for admins the
// Timeline's Areas level, with &view=projects|tasks); &only=<id> shows
// one area in the Plan. This component owns the data and the
// handlers; the views and dialogs only render and call back.

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import ProjectManageModal from "@/components/planner/ProjectManageModal";
import NewProjectModal from "@/components/planner/NewProjectModal";
import SuggestDialog from "@/components/planner/SuggestDialog";
import ProjectPageView from "@/components/planner/ProjectPageView";
import AreasOverview from "@/components/planner/AreasOverview";
import TimelineView from "@/components/planner/TimelineView";
import PlanApp from "@/components/business/PlanApp";
import ProjectModal from "@/components/planner/area/ProjectModal";
import AreasNav from "@/components/areas/AreasNav";
import { TaskDetailsProvider } from "@/components/planner/TaskDetails";
import { isInCurrentWeek, compareTasksByOrder } from "@/components/planner/TaskRow";
import { GoalEditor, newGoal } from "@/components/goals/GoalsPage";
import GoalSummary from "@/components/goals/GoalSummary";
import { useGoals } from "@/hooks/useGoals";
import { useWeekSettings } from "@/hooks/useWeekSettings";
import { useAccess } from "@/lib/access/client";
import { useAreaIdeas } from "@/components/areas/useAreaIdeas";
import { planStampOf, usePlanDates } from "@/components/areas/usePlanDates";
import { apiJson } from "@/lib/plannerApi";
import { compareMilestones, idOf } from "@/lib/milestones";
import { dateKey, periodStart } from "@/lib/goals.mjs";

const VIEWS = [
  { key: "overview", label: "Overview" },
  { key: "plan", label: "Timeline" },
  { key: "area", label: "Area" },
];
// The Timeline's levels (admins): Areas (the default, no ?view=) |
// ?view=projects | ?view=tasks.
const LEVELS = ["areas", "projects", "tasks"];

export default function AreasApp() {
  const access = useAccess();
  // Ideas live in each area's Inbox (the business feature: admin only for now).
  const business = Boolean(access.feature("business")?.allowed);
  const ideaStore = useAreaIdeas(business);
  const router = useRouter();
  const searchParams = useSearchParams();
  const viewParam = searchParams.get("view");
  // Admins start on the Timeline's Areas level (its cards replace the
  // Overview, which only its old link still opens); ?view=projects|tasks
  // are its other levels. Everyone else starts on the Overview, and their
  // Timeline is the plain one.
  const view = business
    ? viewParam === "area" || viewParam === "overview"
      ? viewParam
      : "plan"
    : VIEWS.some((v) => v.key === viewParam)
      ? viewParam
      : LEVELS.includes(viewParam)
        ? "plan"
        : "overview";
  const level = LEVELS.includes(viewParam) ? viewParam : "areas";
  const selectedProjectId = searchParams.get("area");

  const setParams = useCallback(
    (nextView, areaId, only = null) => {
      const params = new URLSearchParams(searchParams.toString());
      params.set("section", "areas");
      if (nextView === "overview" || nextView === "areas") params.delete("view");
      else params.set("view", nextView);
      if (only) params.set("only", only);
      else params.delete("only");
      if (areaId !== undefined) {
        if (areaId) params.set("area", String(areaId));
        else params.delete("area");
      }
      router.replace(`/operations?${params.toString()}`, { scroll: false });
    },
    [router, searchParams],
  );

  const mountedRef = useRef(true);
  const { settings: weekSettings } = useWeekSettings();
  const weekStartsOn = weekSettings.weekStartsOn;
  const goalStore = useGoals();
  const [goalEditor, setGoalEditor] = useState(null);
  const [goalSummaryId, setGoalSummaryId] = useState(null);
  const summaryGoal = goalStore.goals.find((goal) => goal._id === goalSummaryId);

  const [projects, setProjects] = useState([]);
  const [tasks, setTasks] = useState([]);
  const [milestones, setMilestones] = useState([]);
  const [manage, setManage] = useState(null); // { project, tab }
  const [newProjectOpen, setNewProjectOpen] = useState(false);
  const [suggest, setSuggest] = useState(null); // { kind, project, milestone }
  const [startIdea, setStartIdea] = useState(null); // "Start project" on the overview: the area page opens its form

  const tasksRef = useRef(tasks);
  useEffect(() => {
    tasksRef.current = tasks;
  }, [tasks]);

  /* ── data loaders ──────────────────────────────────── */

  const refreshProjects = useCallback(async () => {
    try {
      const data = await apiJson("/api/projects");
      if (mountedRef.current) setProjects(data);
    } catch (e) {
      console.error(e);
    }
  }, []);
  const refreshTasks = useCallback(async () => {
    try {
      const data = await apiJson("/api/tasks");
      if (mountedRef.current) setTasks(data);
    } catch (e) {
      console.error(e);
    }
  }, []);
  const refreshMilestones = useCallback(async () => {
    try {
      const data = await apiJson("/api/project-milestones");
      if (mountedRef.current) setMilestones(data);
    } catch (e) {
      console.error(e);
    }
  }, []);
  const refreshGoals = goalStore.refresh;
  /** Reload what the area views show (projects' milestones, tasks, goals). */
  const refreshAll = useCallback(
    () => Promise.all([refreshMilestones(), refreshTasks(), refreshGoals()]),
    [refreshMilestones, refreshTasks, refreshGoals],
  );

  useEffect(() => {
    mountedRef.current = true;
    refreshProjects();
    refreshTasks();
    refreshMilestones();
    return () => {
      mountedRef.current = false;
    };
  }, [refreshProjects, refreshTasks, refreshMilestones]);

  const planStamp = useMemo(() => planStampOf(tasks), [tasks]);
  const planDates = usePlanDates(business && view === "area" && tasks.length > 0, planStamp);

  const tasksByProject = useMemo(() => {
    const map = new Map();
    for (const t of tasks) {
      const pid = String(t.project);
      const list = map.get(pid) || [];
      list.push(t);
      map.set(pid, list);
    }
    return map;
  }, [tasks]);

  const milestonesByProject = useMemo(() => {
    const map = new Map();
    for (const m of milestones) {
      const pid = idOf(m.project);
      const list = map.get(pid) || [];
      list.push(m);
      map.set(pid, list);
    }
    for (const [k, list] of map.entries()) map.set(k, [...list].sort(compareMilestones));
    return map;
  }, [milestones]);

  /* ── areas ─────────────────────────────────────────── */

  /** Add reviewed milestones/tasks to an area (one request). Throws on error. */
  const addStructure = useCallback(async (projectId, payload) => {
    const data = await apiJson("/api/projects/structure", {
      method: "POST",
      body: JSON.stringify({ projectId, ...payload }),
    });
    if (mountedRef.current) {
      if (data.milestones?.length) setMilestones((prev) => [...prev, ...data.milestones]);
      if (data.tasks?.length) setTasks((prev) => [...prev, ...data.tasks]);
    }
    return data;
  }, []);

  /** Creation flow: the area first, then the reviewed structure. Throws on error. */
  const createProject = useCallback(
    async ({ name, description, headerColor, template, startDate, endDate, milestones: structure }) => {
      const created = await apiJson("/api/projects", {
        method: "POST",
        body: JSON.stringify({
          name,
          ...(description ? { description } : {}),
          ...(template ? { template } : {}),
          ...(headerColor ? { headerColor } : {}),
          ...(startDate ? { startDate } : {}),
          ...(endDate ? { endDate } : {}),
        }),
      });
      if (mountedRef.current) setProjects((prev) => [...prev, created]);
      if (structure?.length) await addStructure(created._id, { milestones: structure });
      return created;
    },
    [addStructure],
  );

  const updateProject = useCallback(
    async (project, patch) => {
      if (mountedRef.current) {
        setProjects((prev) => prev.map((p) => (String(p._id) === String(project._id) ? { ...p, ...patch } : p)));
      }
      try {
        const updated = await apiJson("/api/projects", {
          method: "PATCH",
          body: JSON.stringify({ id: project._id, ...patch }),
        });
        if (mountedRef.current) setProjects((prev) => prev.map((p) => (String(p._id) === String(updated._id) ? updated : p)));
      } catch (e) {
        console.error(e);
        refreshProjects();
      }
    },
    [refreshProjects],
  );

  const deleteProject = useCallback(async (project) => {
    const ok = window.confirm(`Delete area "${project.name}"? Its projects and tasks are deleted too.`);
    if (!ok) return false;
    try {
      await apiJson("/api/projects", { method: "DELETE", body: JSON.stringify({ id: project._id }) });
      if (mountedRef.current) {
        const pid = String(project._id);
        setProjects((prev) => prev.filter((p) => String(p._id) !== pid));
        setTasks((prev) => prev.filter((t) => String(t.project) !== pid));
        setMilestones((prev) => prev.filter((m) => idOf(m.project) !== pid));
      }
      // Its goals became personal on the server.
      refreshGoals();
      return true;
    } catch (e) {
      console.error(e);
      return false;
    }
  }, [refreshGoals]);

  // An area added for a Studio org, or merged with one (StudioAreaLink): show
  // it at once, drop an area the merge removed, then reload what moved.
  const onStudioChange = useCallback(
    ({ project, mergedFrom } = {}) => {
      if (mountedRef.current && project) {
        setProjects((prev) => {
          const kept = prev.filter((p) => !mergedFrom || String(p._id) !== String(mergedFrom.id));
          return kept.some((p) => String(p._id) === String(project._id))
            ? kept.map((p) => (String(p._id) === String(project._id) ? { ...p, ...project } : p))
            : [...kept, project];
        });
      }
      refreshProjects();
      if (mergedFrom) {
        refreshTasks();
        refreshMilestones();
        refreshGoals();
      }
    },
    [refreshProjects, refreshTasks, refreshMilestones, refreshGoals],
  );

  /* ── tasks ─────────────────────────────────────────── */

  const addTask = useCallback(async (project, title, scheduledDate, milestoneId = null) => {
    const normalized = scheduledDate && scheduledDate.length ? scheduledDate : null;
    const scheduledForLater = normalized && !isInCurrentWeek(normalized) ? true : undefined;
    try {
      const created = await apiJson("/api/tasks", {
        method: "POST",
        body: JSON.stringify({
          projectId: project._id,
          title,
          ...(milestoneId ? { milestoneId: String(milestoneId) } : {}),
          ...(normalized ? { scheduledDate: normalized } : {}),
          ...(scheduledForLater ? { scheduledForLater: true } : {}),
        }),
      });
      if (mountedRef.current) setTasks((prev) => [...prev, created]);
      return created;
    } catch (e) {
      console.error(e);
      return null;
    }
  }, []);

  const renameTask = useCallback(async (task, title) => {
    try {
      const updated = await apiJson("/api/tasks", { method: "PATCH", body: JSON.stringify({ id: task._id, title }) });
      if (mountedRef.current) setTasks((prev) => prev.map((t) => (t._id === updated._id ? updated : t)));
    } catch (e) {
      console.error(e);
    }
  }, []);

  /** Move a task (and its subtasks) to a project, or outside one (null). */
  const setTaskMilestone = useCallback(
    async (task, milestoneId) => {
      const next = milestoneId ? String(milestoneId) : null;
      if ((idOf(task.milestone) || null) === next) return;
      const taskId = String(task._id);
      if (mountedRef.current) {
        setTasks((prev) =>
          prev.map((t) => (String(t._id) === taskId || idOf(t.parentTask) === taskId ? { ...t, milestone: next } : t)),
        );
      }
      try {
        await apiJson("/api/tasks", { method: "PATCH", body: JSON.stringify({ id: task._id, milestoneId: next }) });
      } catch (e) {
        console.error(e);
        refreshTasks();
      }
    },
    [refreshTasks],
  );

  const createSubtask = useCallback(async (project, parentTask, title) => {
    try {
      const created = await apiJson("/api/tasks", {
        method: "POST",
        body: JSON.stringify({ projectId: project._id, title, parentTaskId: parentTask._id }),
      });
      if (mountedRef.current) setTasks((prev) => [...prev, created]);
    } catch (e) {
      console.error(e);
    }
  }, []);

  const toggleTask = useCallback(async (task) => {
    try {
      const updated = await apiJson("/api/tasks", {
        method: "PATCH",
        body: JSON.stringify({ id: task._id, completed: !task.completed }),
      });
      if (mountedRef.current) setTasks((prev) => prev.map((t) => (t._id === updated._id ? updated : t)));
    } catch (e) {
      console.error(e);
    }
  }, []);

  const setTaskScheduledDate = useCallback(async (task, dateString) => {
    const normalized = dateString && dateString.length ? dateString : null;
    try {
      const updated = await apiJson("/api/tasks", {
        method: "PATCH",
        body: JSON.stringify({ id: task._id, scheduledDate: normalized }),
      });
      if (mountedRef.current) setTasks((prev) => prev.map((t) => (t._id === updated._id ? updated : t)));
      // A date outside the current week moves the task to "Later"; dates in
      // this week (or clearing it) never touch scheduledForLater.
      if (normalized && !isInCurrentWeek(normalized) && !task.scheduledForLater) {
        try {
          await apiJson("/api/tasks/reorder", {
            method: "PATCH",
            body: JSON.stringify({
              updates: [{ id: task._id, order: Number.isFinite(task.order) ? task.order : 0, scheduledForLater: true }],
            }),
          });
          if (mountedRef.current) {
            setTasks((prev) => prev.map((t) => (t._id === task._id ? { ...t, scheduledForLater: true } : t)));
          }
        } catch (err) {
          console.error(err);
        }
      }
    } catch (e) {
      console.error(e);
    }
  }, []);

  /** Planned span of a task ({ startDate, endDate } as "YYYY-MM-DD" or null). */
  const setTaskDates = useCallback(
    async (task, { startDate, endDate }) => {
      const patch = { startDate: startDate || null, endDate: endDate || null };
      if (mountedRef.current) setTasks((prev) => prev.map((t) => (t._id === task._id ? { ...t, ...patch } : t)));
      try {
        const updated = await apiJson("/api/tasks", { method: "PATCH", body: JSON.stringify({ id: task._id, ...patch }) });
        if (mountedRef.current) setTasks((prev) => prev.map((t) => (t._id === updated._id ? updated : t)));
      } catch (e) {
        console.error(e);
        refreshTasks();
      }
    },
    [refreshTasks],
  );

  const deleteTask = useCallback(
    async (task) => {
      const label = task?.title ? `"${task.title}"` : "this task";
      if (!window.confirm(`Delete ${label}? This also deletes subtasks.`)) return;
      try {
        await apiJson("/api/tasks", { method: "DELETE", body: JSON.stringify({ id: task._id }) });
        if (mountedRef.current) {
          const rootId = String(task._id);
          setTasks((prev) => {
            const byParent = new Map();
            for (const t of prev) {
              const pid = t.parentTask ? String(t.parentTask) : null;
              if (!pid) continue;
              const list = byParent.get(pid) || [];
              list.push(t);
              byParent.set(pid, list);
            }
            const toDelete = new Set([rootId]);
            const queue = [rootId];
            while (queue.length) {
              const cur = queue.shift();
              for (const k of byParent.get(cur) || []) {
                const kidId = String(k._id);
                if (toDelete.has(kidId)) continue;
                toDelete.add(kidId);
                queue.push(kidId);
              }
              if (toDelete.size > 10000) break;
            }
            return prev.filter((t) => !toDelete.has(String(t._id)));
          });
        }
      } catch (e) {
        console.error(e);
        refreshTasks();
      }
    },
    [refreshTasks],
  );

  const moveTask = useCallback(
    async ({ taskId, toProjectId, beforeTaskId, scheduledForLater, toMilestoneId }) => {
      const current = tasksRef.current;
      const dragged = current.find((t) => String(t._id) === String(taskId));
      if (!dragged || dragged.parentTask || dragged.completed) return;

      const fromProjectId = String(dragged.project);
      const targetProjectId = String(toProjectId);
      const sourceIsLater = !!dragged.scheduledForLater;
      const targetIsLater = !!scheduledForLater;
      const isInSection = (pid, later) => (t) =>
        !t.completed && !t.parentTask && String(t.project) === String(pid) && !!t.scheduledForLater === later;
      const sortList = (list) => [...list].sort(compareTasksByOrder);
      const sameList = fromProjectId === targetProjectId && sourceIsLater === targetIsLater;

      const baseFrom = sortList(current.filter(isInSection(fromProjectId, sourceIsLater)).filter((t) => String(t._id) !== String(taskId)));
      const baseTo = sameList
        ? baseFrom
        : sortList(current.filter(isInSection(targetProjectId, targetIsLater)).filter((t) => String(t._id) !== String(taskId)));

      let insertIndex = baseTo.length;
      if (beforeTaskId) {
        const idx = baseTo.findIndex((t) => String(t._id) === String(beforeTaskId));
        if (idx >= 0) insertIndex = idx;
      }
      const moved = { ...dragged, project: targetProjectId, scheduledForLater: targetIsLater };
      const nextTo = [...baseTo];
      nextTo.splice(insertIndex, 0, moved);

      const updates = [];
      const nextById = new Map();
      const applyOrders = (list, pid) => {
        list.forEach((t, idx) => {
          const id = String(t._id);
          const isMoved = id === String(taskId);
          const update = {
            id,
            order: idx,
            ...(isMoved || String(t.project) !== String(pid) ? { projectId: String(pid) } : {}),
            ...(isMoved ? { scheduledForLater: targetIsLater } : {}),
            ...(isMoved && fromProjectId !== targetProjectId ? { milestoneId: null } : {}),
          };
          updates.push(update);
          nextById.set(id, update);
        });
      };
      if (sameList) applyOrders(nextTo, targetProjectId);
      else {
        applyOrders(baseFrom, fromProjectId);
        applyOrders(nextTo, targetProjectId);
      }

      // Dropped on a task of another project: it joins that project too.
      const changesProject =
        toMilestoneId !== undefined && fromProjectId === targetProjectId && (idOf(dragged.milestone) || null) !== (toMilestoneId || null);

      const nextTasks = current.map((task) => {
        const follows = changesProject && (String(task._id) === String(taskId) || idOf(task.parentTask) === String(taskId));
        const t = follows ? { ...task, milestone: toMilestoneId || null } : task;
        const u = nextById.get(String(t._id));
        if (!u) return t;
        const updated = { ...t, order: u.order };
        if (u.projectId) updated.project = u.projectId;
        if (Object.prototype.hasOwnProperty.call(u, "milestoneId")) updated.milestone = u.milestoneId;
        if (typeof u.scheduledForLater === "boolean") updated.scheduledForLater = u.scheduledForLater;
        return updated;
      });
      if (mountedRef.current) setTasks(nextTasks);
      try {
        await apiJson("/api/tasks/reorder", { method: "PATCH", body: JSON.stringify({ updates }) });
        if (changesProject) {
          await apiJson("/api/tasks", { method: "PATCH", body: JSON.stringify({ id: taskId, milestoneId: toMilestoneId || null }) });
        }
      } catch (e) {
        console.error(e);
        refreshTasks();
      }
    },
    [refreshTasks],
  );

  /* ── projects (milestones) ─────────────────────────── */

  const createMilestone = useCallback(async (projectId, data) => {
    const created = await apiJson("/api/project-milestones", {
      method: "POST",
      body: JSON.stringify({ projectId: String(projectId), ...data }),
    });
    if (mountedRef.current) setMilestones((prev) => [...prev, created]);
    return created;
  }, []);

  const updateMilestone = useCallback(
    async (milestone, patch) => {
      const optimistic = { ...patch };
      if (patch.status === "completed") optimistic.completedAt = new Date().toISOString();
      else if (patch.status) optimistic.completedAt = null;
      if (mountedRef.current) {
        setMilestones((prev) => prev.map((m) => (String(m._id) === String(milestone._id) ? { ...m, ...optimistic } : m)));
      }
      try {
        const updated = await apiJson("/api/project-milestones", {
          method: "PATCH",
          body: JSON.stringify({ id: milestone._id, ...patch }),
        });
        if (mountedRef.current) setMilestones((prev) => prev.map((m) => (String(m._id) === String(updated._id) ? updated : m)));
      } catch (e) {
        console.error(e);
        refreshMilestones();
      }
    },
    [refreshMilestones],
  );

  const deleteMilestone = useCallback(
    async (milestone) => {
      if (!window.confirm(`Delete project "${milestone.name}"? Its tasks are kept, outside a project.`)) return false;
      try {
        await apiJson("/api/project-milestones", { method: "DELETE", body: JSON.stringify({ id: milestone._id }) });
        if (mountedRef.current) {
          const mid = String(milestone._id);
          setMilestones((prev) => prev.filter((m) => String(m._id) !== mid));
          setTasks((prev) => prev.map((t) => (idOf(t.milestone) === mid ? { ...t, milestone: null } : t)));
        }
        return true;
      } catch (e) {
        console.error(e);
        refreshMilestones();
        return false;
      }
    },
    [refreshMilestones],
  );

  const reorderMilestones = useCallback(
    async (projectId, orderedIds) => {
      const orderById = new Map(orderedIds.map((id, i) => [String(id), i]));
      if (mountedRef.current) {
        setMilestones((prev) => prev.map((m) => (orderById.has(String(m._id)) ? { ...m, order: orderById.get(String(m._id)) } : m)));
      }
      try {
        await apiJson("/api/project-milestones/reorder", {
          method: "PATCH",
          body: JSON.stringify({ projectId: String(projectId), orderedIds }),
        });
      } catch (e) {
        console.error(e);
        refreshMilestones();
      }
    },
    [refreshMilestones],
  );

  /* ── views ─────────────────────────────────────────── */

  // The Timeline's project window ({ areaId, projectId, taskId }); closing it
  // reloads the Timeline's schedule, which has its own data.
  const [projectWin, setProjectWin] = useState(null);
  const [planVersion, setPlanVersion] = useState(0);
  const closeProjectWin = () => {
    setProjectWin(null);
    setPlanVersion((v) => v + 1);
  };
  const openManage = useCallback((project, tab = "project") => setManage({ project, tab }), []);
  const openArea = useCallback((project) => setParams("area", project?._id || null), [setParams]);

  const selectedProject = useMemo(
    () => (selectedProjectId ? projects.find((p) => String(p._id) === String(selectedProjectId)) || null : null),
    [projects, selectedProjectId],
  );

  // The Area view opened with no area (or one that is gone) shows the first.
  useEffect(() => {
    if (view !== "area" || !projects.length) return;
    if (!selectedProject) setParams("area", projects[0]._id);
  }, [view, projects, selectedProject, setParams]);

  const taskHandlers = {
    onToggleTask: toggleTask,
    onCreateSubtask: createSubtask,
    onDeleteTask: deleteTask,
    onMoveTask: moveTask,
    onSetScheduledDate: setTaskScheduledDate,
    onSetTaskDates: setTaskDates,
    onSetTaskMilestone: setTaskMilestone,
    onRenameTask: renameTask,
    onDropTask: (taskId, milestoneId) => {
      const task = tasksRef.current.find((t) => String(t._id) === String(taskId));
      if (task && !task.parentTask) setTaskMilestone(task, milestoneId);
    },
  };

  // The task window and hover card save through here; a new date goes
  // through setTaskScheduledDate so it still moves the task to Later.
  const updateTaskDetails = async (task, patch) => {
    const { scheduledDate, ...rest } = patch;
    if (Object.keys(rest).length) {
      const updated = await apiJson("/api/tasks", { method: "PATCH", body: JSON.stringify({ id: task._id, ...rest }) });
      if (mountedRef.current) setTasks((prev) => prev.map((t) => (t._id === updated._id ? updated : t)));
      if ("milestoneId" in rest) refreshTasks();
    }
    if ("scheduledDate" in patch) await setTaskScheduledDate(task, scheduledDate);
  };

  return (
    <TaskDetailsProvider projects={projects} milestones={milestones} tasks={tasks} onUpdate={updateTaskDetails} onRefresh={refreshAll}>
      <div className="px-3 md:px-0 space-y-3" data-testid="areas-app">
        <AreasNav
          showOverview={!business}
          showTimeline={!business}
          view={view}
          areas={projects}
          selectedId={view === "area" && selectedProject ? String(selectedProject._id) : null}
          onView={(v) => setParams(v)}
          onArea={(id) => setParams("area", id)}
          onNewArea={() => setNewProjectOpen(true)}
        />

        {view === "plan" && business ? (
          <PlanApp
            level={level}
            onLevel={(next) => setParams(next, undefined, next === "areas" ? null : searchParams.get("only"))}
            only={searchParams.get("only")}
            onOnly={(id) => setParams(level, undefined, id)}
            onShowArea={(id) => setParams("projects", undefined, id)}
            onOpenProject={setProjectWin}
            onOpenArea={(id) => setParams("area", id)}
            areas={projects}
            version={planVersion}
          />
        ) : (
          <div className="rounded-2xl border border-edge bg-surface/40 overflow-hidden">
            {view === "plan" ? (
              access.loading ? null : (
                <TimelineView
                  projects={projects}
                  milestones={milestones}
                  tasks={tasks}
                  onOpenProject={openArea}
                  onOpenMilestone={(project, milestone) =>
                    project && (milestone ? setProjectWin({ areaId: String(project._id), projectId: String(milestone._id) }) : openArea(project))
                  }
                  onManageProject={(project, tab = "project") => openManage(project, tab)}
                />
              )
            ) : view === "overview" && !viewParam && access.loading ? null : view === "overview" ? (
              // (No view asked for: wait for the access answer, which may make it the Timeline.)
              <AreasOverview
                projects={projects}
                milestones={milestones}
                tasksByProject={tasksByProject}
                onOpenArea={openArea}
                onStudioChange={onStudioChange}
                ideas={ideaStore.enabled ? ideaStore : null}
                onStartIdea={(area, idea) => {
                  setStartIdea(idea);
                  openArea(area);
                }}
              />
            ) : (
              <ProjectPageView
                key={selectedProject?._id || "none"}
                project={selectedProject}
                projects={projects}
                milestones={selectedProject ? milestonesByProject.get(String(selectedProject._id)) || [] : []}
                tasks={selectedProject ? tasksByProject.get(String(selectedProject._id)) || [] : []}
                handlers={taskHandlers}
                onSelectProject={openArea}
                onManage={(tab) => selectedProject && openManage(selectedProject, tab)}
                onSuggestMilestones={() => selectedProject && setSuggest({ kind: "milestones", project: selectedProject })}
                onSuggestTasks={(milestone) => selectedProject && setSuggest({ kind: "tasks", project: selectedProject, milestone })}
                onAddTask={addTask}
                onCreateMilestone={(data) => createMilestone(selectedProject._id, data)}
                ideas={selectedProject ? ideaStore.byArea.get(String(selectedProject._id)) || [] : []}
                ideaActions={
                  ideaStore.enabled
                    ? {
                        ...ideaStore,
                        // A started idea is a new project with tasks: load them.
                        start: async (...args) => {
                          const id = await ideaStore.start(...args);
                          await refreshAll();
                          return id;
                        },
                      }
                    : null
                }
                startIdea={startIdea}
                onStartIdeaOpened={() => setStartIdea(null)}
                planDates={planDates}
                onOpenPlan={() => selectedProject && setParams(business ? "projects" : "plan", undefined, String(selectedProject._id))}
                onUpdateMilestone={updateMilestone}
                onUpdateProject={(patch) => selectedProject && updateProject(selectedProject, patch)}
                onStudioChange={onStudioChange}
                onRefresh={refreshAll}
                goals={goalStore.goals}
                onOpenGoal={(goal) => setGoalSummaryId(goal._id)}
                onNewGoal={(area) => {
                  const start = periodStart(dateKey(new Date()), "year", weekStartsOn);
                  setGoalEditor({ ...newGoal(start, "year"), area: String(area._id) });
                }}
              />
            )}
          </div>
        )}
      </div>

      {projectWin ? (
        <ProjectModal
          target={projectWin}
          area={projects.find((p) => String(p._id) === String(projectWin.areaId)) || null}
          milestones={milestonesByProject.get(String(projectWin.areaId)) || []}
          tasks={tasksByProject.get(String(projectWin.areaId)) || []}
          goals={goalStore.goals}
          handlers={taskHandlers}
          planDates={planDates}
          busy={Boolean(manage || suggest || summaryGoal || goalEditor)}
          onAddTask={addTask}
          onUpdateMilestone={updateMilestone}
          onManageAll={() => {
            const area = projects.find((p) => String(p._id) === String(projectWin.areaId));
            if (area) openManage(area, "milestones");
          }}
          onSuggestTasks={(milestone) => {
            const area = projects.find((p) => String(p._id) === String(projectWin.areaId));
            if (area) setSuggest({ kind: "tasks", project: area, milestone });
          }}
          onOpenGoal={(goal) => setGoalSummaryId(goal._id)}
          onOpenArea={(area) => {
            closeProjectWin();
            openArea(area);
          }}
          onRefresh={refreshAll}
          onClose={closeProjectWin}
        />
      ) : null}
      {summaryGoal ? (
        <GoalSummary
          goal={summaryGoal}
          weekStartsOn={weekStartsOn}
          projects={projects}
          milestones={milestones}
          onClose={() => setGoalSummaryId(null)}
          onEdit={(goal) => {
            setGoalSummaryId(null);
            setGoalEditor(goal);
          }}
        />
      ) : null}
      {goalEditor ? (
        <GoalEditor
          key={goalEditor._id || `${goalEditor.cadence}:${goalEditor.periodStart}`}
          initial={goalEditor}
          weekStartsOn={weekStartsOn}
          projects={projects}
          onSave={goalStore.save}
          onDelete={goalStore.remove}
          onClose={() => setGoalEditor(null)}
        />
      ) : null}

      <ProjectManageModal
        open={Boolean(manage)}
        project={manage ? projects.find((p) => String(p._id) === String(manage.project._id)) || manage.project : null}
        milestones={manage ? milestonesByProject.get(String(manage.project._id)) || [] : []}
        tasks={manage ? tasksByProject.get(String(manage.project._id)) || [] : []}
        initialTab={manage?.tab || "project"}
        goals={goalStore.goals}
        onClose={() => setManage(null)}
        actions={{
          updateProject,
          deleteProject,
          createMilestone,
          updateMilestone,
          deleteMilestone,
          reorderMilestones,
          setTaskMilestone,
          addStructure,
          refresh: refreshAll,
        }}
      />

      <NewProjectModal
        open={newProjectOpen}
        onClose={() => setNewProjectOpen(false)}
        onCreate={async (data) => {
          const created = await createProject(data);
          if (data.milestones?.length) openArea(created);
        }}
      />

      <SuggestDialog
        open={Boolean(suggest)}
        kind={suggest?.kind || "milestones"}
        project={suggest?.project || null}
        milestone={suggest?.milestone || null}
        milestones={milestones}
        tasks={tasks}
        onClose={() => setSuggest(null)}
        onConfirm={(payload) =>
          suggest?.kind === "tasks"
            ? addStructure(suggest.project._id, { milestoneId: suggest.milestone?._id || null, tasks: payload.tasks })
            : addStructure(suggest.project._id, { milestones: payload.milestones })
        }
      />
    </TaskDetailsProvider>
  );
}
