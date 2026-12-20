"use client";

// The Tasks column beside the notebook (page and floating window): the
// planner's TasksPanel over the reader's own projects and tasks, loaded here
// because the notebook has no planner state. No calendar, so no "put on a
// day" menu; a task dragged into a note drops its title as text.

import React, { useCallback, useEffect, useState } from "react";
import TasksPanel from "@/components/planner/TasksPanel";
import { TaskDetailsProvider } from "@/components/planner/TaskDetails";
import { apiJson } from "@/lib/plannerApi";

const OPEN_KEY = "pomo.notebookTasksOpen";

/** Whether the column is open, remembered per device. */
export function useNotebookTasksOpen() {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    try { setOpen(localStorage.getItem(OPEN_KEY) === "1"); } catch { /* private mode */ }
  }, []);
  const set = useCallback((next) => {
    setOpen(next);
    try { localStorage.setItem(OPEN_KEY, next ? "1" : "0"); } catch { /* private mode */ }
  }, []);
  return [open, set];
}

export function TasksToggle({ open, onToggle }) {
  return (
    <button
      type="button"
      onClick={onToggle}
      aria-pressed={open}
      aria-label="Tasks column"
      title={open ? "Hide the tasks column" : "Show your tasks beside the notebook"}
      className={`hidden md:inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border text-xs font-medium transition-colors ${
        open ? "border-primary/40 bg-primary-soft text-primary" : "border-edge text-fg-muted hover:text-fg hover:bg-surface-hover"
      }`}
    >
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="w-3.5 h-3.5" aria-hidden="true">
        <rect x="3" y="4" width="18" height="16" rx="2" />
        <path d="M14 4v16M17 8h1M17 12h1" />
      </svg>
      Tasks
    </button>
  );
}

export default function NotebookTasks({ onClose }) {
  const [projects, setProjects] = useState([]);
  const [tasks, setTasks] = useState([]);
  const [milestones, setMilestones] = useState([]);
  const [error, setError] = useState("");

  useEffect(() => {
    let alive = true;
    Promise.all([apiJson("/api/projects"), apiJson("/api/tasks"), apiJson("/api/project-milestones").catch(() => [])])
      .then(([p, t, m]) => { if (alive) { setProjects(p || []); setTasks(t || []); setMilestones(m || []); } })
      .catch((e) => { if (alive) setError(e.message || "Could not load your tasks."); });
    return () => { alive = false; };
  }, []);

  const addTask = useCallback(async (project, title) => {
    try {
      const created = await apiJson("/api/tasks", { method: "POST", body: JSON.stringify({ projectId: project._id, title }) });
      setTasks((prev) => [...prev, created]);
      return created;
    } catch {
      return null;
    }
  }, []);

  const toggleTask = useCallback(async (task) => {
    try {
      const updated = await apiJson("/api/tasks", { method: "PATCH", body: JSON.stringify({ id: task._id, completed: !task.completed }) });
      setTasks((prev) => prev.map((t) => (t._id === updated._id ? updated : t)));
    } catch (e) {
      setError(e.message || "Could not update the task.");
    }
  }, []);

  const updateTask = useCallback(async (task, patch) => {
    const updated = await apiJson("/api/tasks", { method: "PATCH", body: JSON.stringify({ id: task._id, ...patch }) });
    setTasks((prev) => prev.map((t) => (t._id === updated._id ? updated : t)));
  }, []);

  const deleteTask = useCallback(async (task) => {
    if (!window.confirm(`Delete “${task.title}”? This also deletes subtasks.`)) return;
    try {
      await apiJson("/api/tasks", { method: "DELETE", body: JSON.stringify({ id: task._id }) });
      setTasks((prev) => prev.filter((t) => t._id !== task._id && String(t.parentTask || "") !== String(task._id)));
    } catch (e) {
      setError(e.message || "Could not delete the task.");
    }
  }, []);

  return (
    <TaskDetailsProvider projects={projects} milestones={milestones} tasks={tasks} onUpdate={updateTask}>
    <div className="h-full flex flex-col min-h-0">
      {error ? <p role="alert" className="mb-2 text-xs text-danger">{error}</p> : null}
      <div className="flex-1 min-h-0">
        <TasksPanel projects={projects} tasks={tasks} milestones={milestones} weekPlan={null} onAddTask={addTask} onToggleTask={toggleTask} onDeleteTask={deleteTask} onClose={onClose} />
      </div>
    </div>
    </TaskDetailsProvider>
  );
}
