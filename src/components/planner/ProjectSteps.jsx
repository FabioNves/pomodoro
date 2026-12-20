"use client";

// Operations planning on the area page, carried over from the retired
// Business v2 page: a project's three steps (Plan → Schedule → Control,
// ProjectView) and a task's time, rush, waits-on and link (TaskDialog). Both
// load what they need from the business API themselves (one area's projects
// and tasks, plus the whole schedule so one person's hours are shared across
// areas), so the area page only says which project or task to open. The
// business API is admin only (feature `business`), like these windows.

import React, { useCallback, useEffect, useMemo, useState } from "react";
import toast from "react-hot-toast";
import ModalShell from "@/components/planner/ModalShell";
import ProjectView from "@/components/business/ProjectView";
import TaskDialog from "@/components/business/TaskDialog";
import { businessApi } from "@/lib/business/client";
import { planSchedule } from "@/lib/business/engine";
import { localDay } from "@/lib/business/dates";
import { Spinner } from "@/components/business/businessUi";

/** One area's projects + tasks and the whole plan, loaded while `active`. */
function useAreaPlan(areaId, active) {
  const [data, setData] = useState(null);
  const [schedule, setSchedule] = useState(null);
  const [error, setError] = useState("");
  const today = localDay();

  const load = useCallback(async () => {
    if (!areaId) return;
    try {
      const [projects, plan] = await Promise.all([
        businessApi(`/api/business/projects?area=${areaId}`),
        businessApi("/api/business/schedule"),
      ]);
      setData(projects);
      setSchedule(plan);
      setError("");
    } catch (e) {
      setError(e.message || "Could not load the plan.");
    }
  }, [areaId]);

  useEffect(() => {
    if (active) load();
  }, [active, load]);

  const planInput = useMemo(
    () =>
      schedule
        ? {
            businesses: schedule.businesses,
            projects: schedule.projects || [],
            items: schedule.items,
            dependencies: schedule.dependencies,
            mode: schedule.settings.mode,
            hoursPerDay: schedule.settings.hoursPerDay,
            workdays: schedule.settings.workdays,
            today,
          }
        : null,
    [schedule, today],
  );
  const plan = useMemo(() => (planInput ? planSchedule(planInput) : null), [planInput]);

  const mutate = useCallback(
    async (path, method, body, message) => {
      try {
        const res = await businessApi(path, { method, body });
        await load();
        return res || true;
      } catch (e) {
        toast.error(e.message || message);
        await load();
        return false;
      }
    },
    [load],
  );

  return { data, plan, planInput, error, load, mutate };
}

function Loading({ error }) {
  return (
    <div className="flex items-center justify-center gap-2 py-12 text-sm text-fg-muted">
      {error ? <span className="text-danger">{error}</span> : <><Spinner className="w-4 h-4" /> Loading…</>}
    </div>
  );
}

/**
 * A project's Plan → Schedule → Control in a window. `onChanged` runs when it
 * closes after something was saved, so the area page reloads its tasks.
 */
export function ProjectStepsDialog({ areaId, projectId, onClose, onChanged }) {
  const open = Boolean(areaId && projectId);
  const { data, plan, planInput, error, load, mutate } = useAreaPlan(areaId, open);
  const [taskId, setTaskId] = useState(null);
  const [dirty, setDirty] = useState(false);
  const save = useCallback(async (...args) => { setDirty(true); return mutate(...args); }, [mutate]);
  const close = () => {
    setTaskId(null);
    if (dirty) onChanged?.();
    setDirty(false);
    onClose();
  };

  const project = data?.projects.find((p) => p.id === String(projectId)) || null;
  const tasks = data && project ? data.tasks.filter((t) => t.project === project.id) : [];
  const task = taskId && data ? data.tasks.find((t) => t.id === taskId) || null : null;

  return (
    <>
      <ModalShell open={open} onClose={close} title={data?.area?.name || "Project"} subtitle="Plan → Schedule → Control" size="xl" bodyClassName="p-4">
        {project && data ? (
          <ProjectView
            area={data.area}
            business={data.business}
            project={project}
            tasks={tasks}
            plan={plan}
            planInput={planInput}
            onBack={close}
            onOpenTask={(t) => setTaskId(t.id)}
            mutate={save}
            reload={load}
          />
        ) : (
          <Loading error={error || (data && !project ? "This project is no longer there." : "")} />
        )}
      </ModalShell>
      {data ? (
        <TaskDialog task={task} tasks={data.tasks} projects={data.projects} onClose={() => setTaskId(null)} mutate={save} />
      ) : null}
    </>
  );
}

/** One task's planning fields (time, rush, waits on, link) in Operations' task dialog. */
export function TaskPlanningDialog({ areaId, taskId, onClose, onChanged }) {
  const open = Boolean(areaId && taskId);
  const { data, error, mutate } = useAreaPlan(areaId, open);
  const [dirty, setDirty] = useState(false);
  const save = useCallback(async (...args) => { setDirty(true); return mutate(...args); }, [mutate]);
  const close = () => {
    if (dirty) onChanged?.();
    setDirty(false);
    onClose();
  };
  if (!open) return null;
  const task = data ? data.tasks.find((t) => t.id === String(taskId)) || null : null;
  if (!task) {
    return (
      <ModalShell open onClose={close} title="Task" size="sm" zClass="z-[80]">
        <Loading error={error || (data ? "This task is no longer there." : "")} />
      </ModalShell>
    );
  }
  return <TaskDialog task={task} tasks={data.tasks} projects={data.projects} onClose={close} mutate={save} />;
}
