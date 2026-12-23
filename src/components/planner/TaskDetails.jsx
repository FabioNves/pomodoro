"use client";

// Task details for the planner's project tasks (Tasks page rows and the
// Tasks column beside the calendar and the notebook):
//
// - resting the pointer on a task shows a card beside it with the whole
//   title, its project, dates and notes, where notes can be added;
// - clicking it opens the task window, read only, with an Edit button.
//
// One provider per screen holds both; rows ask `useTaskDetails()` for
// `bind(task)` (hover handlers) and `open(task)`. Without a provider the hook
// returns null and rows behave as before.

import React, { createContext, useCallback, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import ModalShell from "@/components/planner/ModalShell";
import { getProjectColorMeta } from "@/lib/projectColors";
import { IconArea, IconProject, IconTask } from "@/components/areas/AreaIcons";
import { formatDateRange, isInvalidRange } from "@/lib/milestones";
import Dropdown from "@/components/ui/Dropdown";
import { useAccess } from "@/lib/access/client";
import { OutLink } from "@/components/business/LinkField";
import { TaskPlanningDialog } from "@/components/planner/ProjectSteps";
import { expectedHours, formatHours } from "@/lib/business/engine";

const Ctx = createContext(null);
export const useTaskDetails = () => useContext(Ctx);

const idOf = (v) => (v == null ? null : typeof v === "object" ? String(v._id || v) : String(v));
const dateInput = (v) => {
  if (!v) return "";
  const d = new Date(v);
  return Number.isNaN(d.getTime()) ? "" : `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};
const dateShow = (v) => {
  if (!v) return "";
  const d = new Date(v);
  return Number.isNaN(d.getTime()) ? "" : d.toLocaleDateString(undefined, { weekday: "short", day: "numeric", month: "short", year: "numeric" });
};
const field = "w-full px-3 py-2 rounded-lg bg-surface-2 border border-edge text-sm text-fg outline-none focus:border-focus";

/** "▤ Lexis Hub · ▭ Launch": the task's area and project, each with its icon in the area's colour. */
function Where({ facts, size = "w-3.5 h-3.5" }) {
  return (
    <>
      <IconArea className={`${size} shrink-0 ${facts.textClass}`} />
      <span className="truncate">{facts.project.name}</span>
      {facts.milestone ? (
        <>
          <span className="text-fg-subtle">·</span>
          <IconProject className={`${size} shrink-0 ${facts.textClass}`} />
          <span className="truncate">{facts.milestone.name}</span>
        </>
      ) : null}
    </>
  );
}

function useFacts(task, projects, milestones, tasks) {
  return useMemo(() => {
    if (!task) return null;
    const project = projects.find((p) => String(p._id) === idOf(task.project)) || null;
    const milestone = task.milestone ? milestones.find((m) => String(m._id) === idOf(task.milestone)) || null : null;
    const subtasks = tasks.filter((t) => idOf(t.parentTask) === String(task._id));
    return {
      project,
      colorClass: project ? getProjectColorMeta(project.headerColor).swatchClass : "bg-fg-subtle",
      textClass: project ? getProjectColorMeta(project.headerColor).textClass : "text-fg-subtle",
      milestone,
      subtasks,
      date: dateShow(task.scheduledDate),
      span: task.startDate || task.endDate ? formatDateRange(task.startDate, task.endDate) : "",
    };
  }, [task, projects, milestones, tasks]);
}

/**
 * @param {object} props
 * @param {object[]} props.projects
 * @param {object[]} [props.milestones]
 * @param {object[]} props.tasks       every task, so the cards follow updates
 * @param {(task: object, patch: object) => Promise<any>} props.onUpdate
 *   patch keys: title, notes, scheduledDate, startDate, endDate, milestoneId
 */
export function TaskDetailsProvider({ projects = [], milestones = [], tasks = [], onUpdate, onRefresh, children }) {
  const [peek, setPeek] = useState(null); // { id, rect, pinned }
  const [openId, setOpenId] = useState(null);
  const [planning, setPlanning] = useState(null); // { areaId, taskId }
  const openTimer = useRef(0);
  const closeTimer = useRef(0);
  const anchor = useRef(null); // the row the card is for
  const clear = () => { clearTimeout(openTimer.current); clearTimeout(closeTimer.current); };
  useEffect(() => clear, []);

  const hide = useCallback(() => {
    clear();
    closeTimer.current = setTimeout(() => setPeek((p) => (p?.pinned ? p : null)), 180);
  }, []);
  const keep = useCallback(() => clearTimeout(closeTimer.current), []);
  const pin = useCallback(() => setPeek((p) => (p ? { ...p, pinned: true } : p)), []);
  const closePeek = useCallback(() => { clear(); setPeek(null); }, []);

  const bind = useCallback((task) => ({
    onMouseEnter: (e) => {
      const el = e.currentTarget;
      anchor.current = el;
      clear();
      openTimer.current = setTimeout(() => {
        setPeek((p) => (p?.pinned ? p : { id: String(task._id), rect: el.getBoundingClientRect(), pinned: false }));
      }, 450);
    },
    onMouseLeave: hide,
    onDragStart: closePeek,
  }), [hide, closePeek]);

  // A row that goes away under the pointer (its window closed) never says
  // the pointer left: its card goes with it.
  useEffect(() => {
    if (!peek || peek.pinned) return undefined;
    const check = setInterval(() => {
      if (!anchor.current?.isConnected) setPeek((p) => (p?.pinned ? p : null));
    }, 300);
    return () => clearInterval(check);
  }, [peek]);

  const open = useCallback((task) => { closePeek(); setOpenId(String(task._id)); }, [closePeek]);

  const value = useMemo(() => ({ bind, open }), [bind, open]);
  const peekTask = peek ? tasks.find((t) => String(t._id) === peek.id) : null;
  const openTask = openId ? tasks.find((t) => String(t._id) === openId) : null;

  return (
    <Ctx.Provider value={value}>
      {children}
      {peekTask ? (
        <PeekCard
          key={peek.id}
          task={peekTask}
          rect={peek.rect}
          pinned={peek.pinned}
          projects={projects}
          milestones={milestones}
          tasks={tasks}
          onEnter={keep}
          onLeave={hide}
          onPin={pin}
          onClose={closePeek}
          onOpen={() => open(peekTask)}
          onUpdate={onUpdate}
        />
      ) : null}
      {openTask ? (
        <TaskWindow
          key={openId}
          task={openTask}
          projects={projects}
          milestones={milestones}
          tasks={tasks}
          onUpdate={onUpdate}
          onClose={() => setOpenId(null)}
          onPlan={() => {
            setOpenId(null);
            setPlanning({ areaId: idOf(openTask.project), taskId: String(openTask._id) });
          }}
        />
      ) : null}
      <TaskPlanningDialog
        areaId={planning?.areaId || null}
        taskId={planning?.taskId || null}
        onClose={() => setPlanning(null)}
        onChanged={onRefresh}
      />
    </Ctx.Provider>
  );
}

function PeekCard({ task, rect, pinned, projects, milestones, tasks, onEnter, onLeave, onPin, onClose, onOpen, onUpdate }) {
  const facts = useFacts(task, projects, milestones, tasks);
  const ref = useRef(null);
  const [pos, setPos] = useState(null);
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(task.notes || "");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const w = el.offsetWidth, h = el.offsetHeight, vw = window.innerWidth, vh = window.innerHeight;
    let left = rect.right + 8;
    if (left + w > vw - 8) left = rect.left - w - 8;
    if (left < 8) left = Math.max(8, Math.min(rect.left, vw - w - 8));
    const top = Math.max(8, Math.min(rect.top, vh - h - 8));
    setPos({ top, left });
  }, [rect, editing]);

  // Pinned (writing notes): a click elsewhere or Escape closes it.
  useEffect(() => {
    if (!pinned) return;
    const down = (e) => { if (!ref.current?.contains(e.target)) onClose(); };
    const key = (e) => { if (e.key === "Escape") onClose(); };
    document.addEventListener("mousedown", down, true);
    document.addEventListener("keydown", key);
    return () => { document.removeEventListener("mousedown", down, true); document.removeEventListener("keydown", key); };
  }, [pinned, onClose]);

  const save = async () => {
    setSaving(true); setError("");
    try { await onUpdate(task, { notes: draft.trim() }); setEditing(false); }
    catch (e) { setError(e?.message || "Could not save the notes."); }
    finally { setSaving(false); }
  };

  return createPortal(
    <div
      ref={ref}
      role="dialog"
      aria-label={`Task: ${task.title}`}
      onMouseEnter={onEnter}
      onMouseLeave={onLeave}
      style={{ position: "fixed", top: pos?.top ?? 0, left: pos?.left ?? 0, visibility: pos ? "visible" : "hidden" }}
      className="z-[80] w-[300px] max-w-[calc(100vw-16px)] rounded-xl border border-edge bg-surface shadow-xl text-fg divide-y divide-edge"
    >
      <div className="p-3 space-y-1.5">
        {facts.project ? (
          <p className="flex items-center gap-1.5 min-w-0 text-[11px] text-fg-muted">
            <Where facts={facts} size="w-3 h-3" />
          </p>
        ) : null}
        <button type="button" onClick={onOpen} className={`block w-full text-left text-sm font-semibold leading-snug break-words hover:text-primary ${task.completed ? "line-through text-fg-subtle" : ""}`}>
          {task.title}
        </button>
        <div className="flex flex-wrap gap-1.5 text-[11px]">
          <span className={`rounded-full border px-2 py-0.5 font-medium ${task.completed ? "border-success/40 text-success" : "border-primary/40 text-primary"}`}>{task.completed ? "Done" : "Pending"}</span>
          {facts.date ? <span className="rounded-full border border-edge px-2 py-0.5 text-fg-muted">{facts.date}</span> : null}
          {facts.span ? <span className="rounded-full border border-edge px-2 py-0.5 text-fg-muted">{facts.span}</span> : null}
          {facts.subtasks.length ? <span className="rounded-full border border-edge px-2 py-0.5 text-fg-muted">{facts.subtasks.filter((s) => s.completed).length}/{facts.subtasks.length} subtasks</span> : null}
        </div>
      </div>
      <div className="p-3">
        {editing ? (
          <div className="space-y-2">
            <textarea
              autoFocus
              rows={4}
              maxLength={4000}
              value={draft}
              onFocus={onPin}
              onChange={(e) => setDraft(e.target.value)}
              placeholder="Notes…"
              className={`${field} text-xs resize-y`}
            />
            {error ? <p role="alert" className="text-[11px] text-danger">{error}</p> : null}
            <div className="flex justify-end gap-1.5">
              <button type="button" onClick={() => { setEditing(false); setDraft(task.notes || ""); }} className="px-2.5 py-1 rounded-lg text-xs text-fg-muted hover:bg-surface-hover">Cancel</button>
              <button type="button" disabled={saving} onClick={save} className="px-2.5 py-1 rounded-lg text-xs font-semibold bg-primary text-primary-fg hover:bg-primary-hover disabled:opacity-50">{saving ? "Saving…" : "Save"}</button>
            </div>
          </div>
        ) : task.notes ? (
          <div className="space-y-1.5">
            <p className="max-h-40 overflow-y-auto text-xs leading-relaxed text-fg-muted whitespace-pre-wrap break-words">{task.notes}</p>
            <button type="button" onClick={() => { onPin(); setDraft(task.notes || ""); setEditing(true); }} className="text-xs font-medium text-primary">Edit notes</button>
          </div>
        ) : (
          <button type="button" onClick={() => { onPin(); setDraft(""); setEditing(true); }} className="text-xs font-medium text-primary">+ Add notes</button>
        )}
      </div>
    </div>,
    document.body,
  );
}

/** A task's planning fields (time, waits on, link) and the way to change them. */
function PlanningFacts({ task, tasks, onPlan }) {
  const access = useAccess();
  const hours = expectedHours(task.estimate);
  const waits = (task.waitsOn || [])
    .map((id) => tasks.find((t) => String(t._id) === idOf(id)))
    .filter((t) => t && !t.completed);
  const link = task.link?.href ? { label: task.link.label || "Open", href: task.link.href } : null;
  const any = hours || waits.length || link;
  // The business API behind the planning dialog is admin only for now.
  const canPlan = Boolean(onPlan && task.project && access.feature("business")?.allowed);
  if (!any && !canPlan) return null;
  return (
    <div className="py-3 flex flex-wrap items-center gap-x-4 gap-y-1.5 text-sm">
      {hours ? <span><span className="text-xs text-fg-subtle">Time </span>~{formatHours(hours)}</span> : null}
      {waits.length ? (
        <span className="min-w-0 truncate"><span className="text-xs text-fg-subtle">Waits on </span>{waits.map((t) => t.title).join(", ")}</span>
      ) : null}
      {link ? <OutLink link={link} className="inline-flex items-center gap-1 min-w-0 text-primary hover:underline underline-offset-2" /> : null}
      {canPlan ? (
        <button type="button" onClick={onPlan} className={`text-xs font-medium text-primary hover:underline underline-offset-2 ${any ? "ml-auto" : ""}`}>
          {any ? "Change time & order" : "Add time, order & link"}
        </button>
      ) : null}
    </div>
  );
}

function TaskWindow({ task, projects, milestones, tasks, onUpdate, onClose, onPlan }) {
  const facts = useFacts(task, projects, milestones, tasks);
  const [editing, setEditing] = useState(false);
  const [form, setForm] = useState(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const projectMilestones = milestones.filter((m) => idOf(m.project) === idOf(task.project));

  const startEdit = () => {
    setForm({
      title: task.title || "",
      notes: task.notes || "",
      scheduledDate: dateInput(task.scheduledDate),
      startDate: dateInput(task.startDate),
      endDate: dateInput(task.endDate),
      milestoneId: idOf(task.milestone) || "",
    });
    setError("");
    setEditing(true);
  };
  const set = (k, v) => setForm((f) => ({ ...f, [k]: v }));
  const rangeBad = form ? isInvalidRange(form.startDate, form.endDate) : false;

  const save = async () => {
    if (!form.title.trim() || rangeBad) return;
    const patch = {};
    if (form.title.trim() !== task.title) patch.title = form.title.trim();
    if (form.notes.trim() !== (task.notes || "")) patch.notes = form.notes.trim();
    if (form.scheduledDate !== dateInput(task.scheduledDate)) patch.scheduledDate = form.scheduledDate || null;
    if (form.startDate !== dateInput(task.startDate)) patch.startDate = form.startDate || null;
    if (form.endDate !== dateInput(task.endDate)) patch.endDate = form.endDate || null;
    if (!task.parentTask && form.milestoneId !== (idOf(task.milestone) || "")) patch.milestoneId = form.milestoneId || null;
    if (!Object.keys(patch).length) { setEditing(false); return; }
    setSaving(true); setError("");
    try { await onUpdate(task, patch); setEditing(false); }
    catch (e) { setError(e?.message || "Could not save the task."); }
    finally { setSaving(false); }
  };

  const editButton = !editing ? (
    <button type="button" onClick={startEdit} className="px-3 py-1 rounded-lg border border-edge text-xs font-medium text-fg-muted hover:text-fg hover:bg-surface-hover">
      Edit
    </button>
  ) : null;

  const footer = editing ? (
    <>
      <button type="button" onClick={() => setEditing(false)} className="px-3 py-2 rounded-lg text-sm text-fg-muted hover:bg-surface-hover">Cancel</button>
      <button type="button" disabled={saving || !form.title.trim() || rangeBad} onClick={save} className="px-4 py-2 rounded-lg text-sm font-semibold bg-primary text-primary-fg hover:bg-primary-hover disabled:opacity-40">{saving ? "Saving…" : "Save"}</button>
    </>
  ) : null;

  return (
    <ModalShell open title="Task" size="md" zClass="z-[75]" onClose={saving ? undefined : onClose} headerRight={editButton} footer={footer}>
      {editing ? (
        <div className="p-5 space-y-3">
          <label className="block text-xs font-medium text-fg-muted">Title<input className={`${field} mt-1`} maxLength={200} value={form.title} onChange={(e) => set("title", e.target.value)} autoFocus /></label>
          <label className="block text-xs font-medium text-fg-muted">Notes<textarea rows={5} maxLength={4000} className={`${field} mt-1 resize-y`} value={form.notes} onChange={(e) => set("notes", e.target.value)} /></label>
          <label className="block text-xs font-medium text-fg-muted">Date<input type="date" className={`${field} mt-1`} value={form.scheduledDate} onChange={(e) => set("scheduledDate", e.target.value)} /></label>
          <div className="grid grid-cols-2 gap-3">
            <label className="block text-xs font-medium text-fg-muted">Start<input type="date" className={`${field} mt-1`} value={form.startDate} max={form.endDate || undefined} onChange={(e) => set("startDate", e.target.value)} /></label>
            <label className="block text-xs font-medium text-fg-muted">End<input type="date" className={`${field} mt-1`} value={form.endDate} min={form.startDate || undefined} onChange={(e) => set("endDate", e.target.value)} /></label>
          </div>
          {rangeBad ? <p className="text-xs text-danger">End is before start.</p> : null}
          {!task.parentTask && projectMilestones.length ? (
            <div className="text-xs font-medium text-fg-muted">
              <span className="block mb-1">Project</span>
              <Dropdown
                value={form.milestoneId}
                onChange={(v) => set("milestoneId", v || "")}
                options={[
                  { value: "", label: "Outside a project", colorClass: "border border-edge-strong", icon: IconTask },
                  ...projectMilestones.map((m) => ({ value: String(m._id), label: m.name, colorClass: facts?.colorClass, icon: IconProject })),
                ]}
                block
                menuLabel="Project"
                triggerClassName="rounded-lg! bg-surface-2! px-3! py-2! hover:border-edge-strong"
              />
            </div>
          ) : null}
          {error ? <p role="alert" className="text-xs text-danger">{error}</p> : null}
        </div>
      ) : (
        <div className="px-5 divide-y divide-edge text-fg">
          <div className="py-4 space-y-2">
            {facts.project ? (
              <p className="flex items-center gap-1.5 min-w-0 text-xs text-fg-muted">
                <Where facts={facts} />
              </p>
            ) : null}
            <h2 className={`text-lg font-semibold leading-snug break-words ${task.completed ? "line-through text-fg-subtle" : ""}`}>{task.title}</h2>
            <span className={`inline-flex rounded-full border px-2.5 py-0.5 text-xs font-semibold ${task.completed ? "border-success/40 bg-success-soft text-success" : "border-primary/40 bg-primary-soft text-primary"}`}>{task.completed ? "Done" : "Pending"}</span>
          </div>
          <dl className="py-4 grid grid-cols-2 gap-3 text-sm">
            <div><dt className="text-xs text-fg-subtle">Date</dt><dd className="mt-0.5">{facts.date || "—"}</dd></div>
            <div><dt className="text-xs text-fg-subtle">Start – end</dt><dd className="mt-0.5">{facts.span || "—"}</dd></div>
          </dl>
          <PlanningFacts task={task} tasks={tasks} onPlan={onPlan} />
          <section className="py-4">
            <h3 className="text-sm font-semibold mb-1.5">Notes</h3>
            <p className="text-sm leading-relaxed text-fg-muted whitespace-pre-wrap break-words">{task.notes || "No notes yet."}</p>
          </section>
          {facts.subtasks.length ? (
            <section className="py-4">
              <h3 className="text-sm font-semibold mb-1.5">Subtasks · {facts.subtasks.filter((s) => s.completed).length}/{facts.subtasks.length}</h3>
              <ul className="space-y-1 text-sm">
                {facts.subtasks.map((s) => <li key={s._id} className={s.completed ? "line-through text-fg-subtle" : ""}>{s.completed ? "✓" : "○"} {s.title}</li>)}
              </ul>
            </section>
          ) : null}
        </div>
      )}
    </ModalShell>
  );
}
