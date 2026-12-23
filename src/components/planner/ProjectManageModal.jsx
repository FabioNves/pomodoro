"use client";

// The area "⋮" modal: three tabs for the area itself (a planner Project),
// its projects (ProjectMilestone: create by hand or with AI, edit, reorder,
// status, function, goal, complete, delete) and its tasks (move between
// projects, suggest tasks per project).

import React, { useEffect, useMemo, useState } from "react";
import ModalShell from "@/components/planner/ModalShell";
import SuggestDialog from "@/components/planner/SuggestDialog";
import Dropdown from "@/components/ui/Dropdown";
import {
  IconSparkle,
  MilestoneMeta,
  MilestoneToggle,
  ProgressBar,
} from "@/components/planner/MilestoneBits";
import { PROJECT_COLORS, getProjectColorMeta } from "@/lib/projectColors";
import { IconArea, IconProject, IconTask } from "@/components/areas/AreaIcons";
import {
  MILESTONE_STATUSES,
  compareMilestones,
  idOf,
  isInvalidRange,
  milestoneProgress,
  toDateInput,
} from "@/lib/milestones";
import { compareTasksByOrder } from "@/components/planner/TaskRow";
import { Locked } from "@/components/access/Gate";
import { HelpTip } from "@/components/business/IdeaTasks";
import { StudioIcon, useStudioOrgs } from "@/components/planner/StudioAreaLink";
import {
  FunctionChip,
  FunctionSelect,
  GoalChip,
  GoalSelect,
  areaFunctions,
  orgOfArea,
} from "@/components/planner/ProjectLinks";
import { isSignedIn } from "@/lib/plannerApi";
import { Segmented } from "@/components/notebook/notebookUi";
import LinkField from "@/components/business/LinkField";
import { businessApi } from "@/lib/business/client";

const TABS = [
  { key: "project", label: "Area" },
  { key: "milestones", label: "Projects" },
  { key: "tasks", label: "Tasks" },
];

const inputClass =
  "w-full px-3 py-2 rounded-lg bg-surface-2 border border-edge text-sm outline-none focus:ring-2 focus:ring-focus/40";
const smallInputClass =
  "px-1.5 py-0.5 rounded bg-surface-2 border border-edge text-[11px] text-fg outline-none";
const labelClass = "block text-xs font-medium text-fg-muted mb-1";

const STATUS_DOT = {
  muted: "bg-edge-strong",
  primary: "bg-primary",
  warning: "bg-warning",
  success: "bg-success",
};
export const STATUS_OPTIONS = MILESTONE_STATUSES.map((s) => ({
  value: s.key,
  label: s.label,
  colorClass: STATUS_DOT[s.tone] || "bg-edge-strong",
}));

/** The app Dropdown, sized to sit inside a row. */
export function SmallDropdown({ value, onChange, options, menuLabel, align = "end", className = "" }) {
  return (
    <Dropdown
      value={value}
      onChange={onChange}
      options={options}
      menuLabel={menuLabel}
      align={align}
      className={className}
      triggerClassName="max-w-full text-xs! pl-2! pr-1.5! py-1! sm:pl-2! sm:pr-1.5! sm:py-1! rounded-lg! bg-surface-2!"
    />
  );
}

function IconGrip({ className = "" }) {
  return (
    <svg viewBox="0 0 24 24" fill="currentColor" className={className} aria-hidden="true">
      <circle cx="9" cy="6" r="1.5" />
      <circle cx="15" cy="6" r="1.5" />
      <circle cx="9" cy="12" r="1.5" />
      <circle cx="15" cy="12" r="1.5" />
      <circle cx="9" cy="18" r="1.5" />
      <circle cx="15" cy="18" r="1.5" />
    </svg>
  );
}

const sameId = (a, b) => a != null && b != null && String(a?._id ?? a) === String(b?._id ?? b);

/* ── Area tab ────────────────────────────────────────── */

function StudioRow({ project, studio }) {
  const org = orgOfArea(project, studio);
  if (!org) return null;
  return (
    <div className="flex items-center gap-2 rounded-xl border border-edge bg-surface-2/50 px-3 py-2">
      <StudioIcon className="w-4 h-4 text-primary shrink-0" />
      <div className="flex-1 min-w-0 text-sm">
        <span className="text-fg-muted">Movez-Studio · </span>
        <span className="font-medium text-fg">{org.name}</span>
      </div>
      <HelpTip>
        Mission, vision, values and functions come from the organization in Movez-Studio. Edit them there; they show here
        read only.
      </HelpTip>
      {org.url ? (
        <a
          href={org.url}
          target="_blank"
          rel="noopener noreferrer"
          className="text-xs font-medium text-primary hover:underline whitespace-nowrap"
        >
          Open in Studio
        </a>
      ) : null}
    </div>
  );
}

const KINDS = [
  { value: "project", label: "Project" },
  { value: "quick", label: "Quick job" },
];

/**
 * The business this area is (Business.area), from the retired Business v2
 * page: where the work happens (link) and its "done by" date, or a business
 * to link. Admin only, like the business API (wrapped in <Locked>).
 */
function BusinessRow({ project, onMoved }) {
  const areaId = String(project._id);
  const [moving, setMoving] = useState(false);
  const [state, setState] = useState(null); // { business, legacy, unlinked }
  const [error, setError] = useState("");
  const load = async () => {
    try {
      const [own, areas] = await Promise.all([
        businessApi(`/api/business/projects?area=${areaId}`),
        businessApi("/api/business/areas"),
      ]);
      setState({ business: own.business, legacy: own.legacy || 0, unlinked: areas.unlinked || [] });
      setError("");
    } catch (e) {
      setError(e.message || "Could not load the business.");
    }
  };
  useEffect(() => {
    load();
  }, [areaId]);
  const patch = async (body) => {
    try {
      await businessApi("/api/business", { method: "PATCH", body });
      await load();
      return true;
    } catch (e) {
      setError(e.message || "Could not save the business.");
      return false;
    }
  };
  if (error) return <p className="text-xs text-danger">{error}</p>;
  if (!state) return null;
  const { business, unlinked, legacy } = state;
  const moveLegacy = async () => {
    if (moving) return;
    setMoving(true);
    try {
      await businessApi("/api/business/move", { method: "POST", body: { businessId: business.id } });
      await load();
      onMoved?.();
    } catch (e) {
      setError(e.message || "Could not move them.");
    } finally {
      setMoving(false);
    }
  };
  if (!business && !unlinked.length) return null;
  return (
    <div className="rounded-xl border border-edge bg-surface-2/50 px-3 py-2 space-y-2">
      <div className="flex items-center gap-2 text-sm">
        <span className="text-fg-muted">Business</span>
        {business ? (
          <span className="font-medium text-fg truncate">{business.name}</span>
        ) : (
          <SmallDropdown
            value=""
            onChange={(id) => id && patch({ id, area: areaId })}
            options={[{ value: "", label: "Link a business…" }, ...unlinked.map((b) => ({ value: b.id, label: b.name }))]}
            menuLabel="Business"
            align="start"
          />
        )}
        <span className="flex-1" />
        <HelpTip>
          When the area is a business, the Plan schedules its projects together and its &quot;done by&quot; date gives the chance
          of making it.
        </HelpTip>
      </div>
      {business ? (
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-xs text-fg-muted">
          <div className="min-w-0 flex-1">
            <LinkField value={business.link} onSave={(link) => patch({ id: business.id, link })} />
          </div>
          <label className="flex items-center gap-1.5">
            Done by
            <input
              type="date"
              defaultValue={business.target || ""}
              key={business.target || "none"}
              onBlur={(e) => {
                const value = e.target.value || null;
                if (value !== business.target) patch({ id: business.id, target: value });
              }}
              className={smallInputClass}
            />
          </label>
        </div>
      ) : null}
      {business && legacy > 0 ? (
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <span className="text-fg-muted">
            {legacy} item{legacy === 1 ? " is" : "s are"} still on the old Business checklist.
          </span>
          <button type="button" onClick={moveLegacy} disabled={moving} className="font-medium text-primary hover:underline disabled:opacity-50">
            {moving ? "Moving…" : "Move them into this area"}
          </button>
          <HelpTip align="start">
            Each item becomes a task of this area, keeping its time, rush, link, status and what it waits on. The old items are
            kept, marked as moved.
          </HelpTip>
        </div>
      ) : null}
    </div>
  );
}

function AreaTab({ project, milestones, tasks, studio, actions, onClose }) {
  const [name, setName] = useState(project.name || "");
  const [description, setDescription] = useState(project.description || "");
  const [startDate, setStartDate] = useState(toDateInput(project.startDate));
  const [endDate, setEndDate] = useState(toDateInput(project.endDate));
  const [saving, setSaving] = useState(false);
  const badRange = isInvalidRange(startDate, endDate);
  const dirty =
    name.trim() !== (project.name || "") ||
    description.trim() !== (project.description || "") ||
    startDate !== toDateInput(project.startDate) ||
    endDate !== toDateInput(project.endDate);

  const save = async () => {
    if (!name.trim() || badRange) return;
    setSaving(true);
    try {
      await actions.updateProject(project, {
        name: name.trim(),
        description: description.trim(),
        startDate: startDate || null,
        endDate: endDate || null,
      });
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-3">
      <StudioRow project={project} studio={studio} />
      <Locked feature="business">
        <BusinessRow project={project} onMoved={actions.refresh} />
      </Locked>
      <div>
        <label htmlFor="area-name" className={labelClass}>Name</label>
        <input id="area-name" value={name} onChange={(e) => setName(e.target.value)} className={inputClass} maxLength={80} />
      </div>
      <div>
        <label htmlFor="area-description" className={labelClass}>Description</label>
        <textarea
          id="area-description"
          value={description}
          onChange={(e) => setDescription(e.target.value)}
          rows={2}
          maxLength={1000}
          placeholder="What is this area about?"
          className={`${inputClass} resize-y`}
        />
      </div>
      <div>
        <div className="flex items-center gap-1.5 mb-1">
          <span className="text-xs font-medium text-fg-muted">Dates</span>
          <HelpTip align="start">
            Shown on the timeline. Leave them empty and the area spans its dated projects and tasks.
          </HelpTip>
        </div>
        <div className="flex items-center gap-2">
          <input
            type="date"
            aria-label="Start date"
            value={startDate}
            onChange={(e) => setStartDate(e.target.value)}
            className={`${inputClass} min-w-0`}
          />
          <span className="text-fg-subtle text-sm" aria-hidden="true">–</span>
          <input
            type="date"
            aria-label="End date"
            value={endDate}
            onChange={(e) => setEndDate(e.target.value)}
            className={`${inputClass} min-w-0`}
            min={startDate || undefined}
          />
        </div>
        {badRange ? <p className="mt-1 text-xs text-danger">The end date is before the start date.</p> : null}
      </div>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <span className="text-xs font-medium text-fg-muted">Colour</span>
        <div className="flex gap-2">
          {PROJECT_COLORS.map((c) => (
            <button
              key={c.key}
              type="button"
              className={`w-6 h-6 rounded-full ${c.swatchClass} border-2 transition-transform hover:scale-105 ${
                project.headerColor === c.key ? "border-fg" : "border-transparent"
              }`}
              aria-label={c.label}
              aria-pressed={project.headerColor === c.key}
              onClick={() => actions.updateProject(project, { headerColor: c.key })}
            />
          ))}
        </div>
      </div>
      <div className="flex items-center justify-between gap-2 pt-1">
        <div className="text-xs text-fg-subtle">
          {milestones.length} project{milestones.length === 1 ? "" : "s"} · {tasks.filter((t) => !t.parentTask).length} tasks
        </div>
        <button
          type="button"
          className="px-3 py-2 rounded-lg bg-primary hover:bg-primary-hover text-primary-fg text-sm disabled:opacity-50"
          onClick={save}
          disabled={!dirty || !name.trim() || badRange || saving}
        >
          {saving ? "Saving…" : "Save changes"}
        </button>
      </div>
      <div className="border-t border-edge pt-3 flex items-center gap-2">
        <button
          type="button"
          className="px-3 py-1.5 rounded-lg border border-danger/30 text-danger text-sm hover:bg-danger-soft"
          onClick={async () => {
            const ok = await actions.deleteProject(project);
            if (ok) onClose?.();
          }}
        >
          Delete area
        </button>
        <HelpTip align="start">Deletes its projects and tasks too. Its goals stay, as personal goals.</HelpTip>
      </div>
    </div>
  );
}

/* ── Projects tab ────────────────────────────────────── */

/** Create or edit one project. `bare` drops the box, for a modal that holds only this form. */
export function ProjectForm({ initial, functions, goals, areaId, signedIn, onSubmit, onCancel, submitLabel = "Save", bare = false }) {
  const [name, setName] = useState(initial?.name || "");
  const [description, setDescription] = useState(initial?.description || "");
  const [status, setStatus] = useState(initial?.status || "planned");
  const [startDate, setStartDate] = useState(toDateInput(initial?.startDate));
  const [endDate, setEndDate] = useState(toDateInput(initial?.endDate));
  const [businessFunction, setBusinessFunction] = useState(initial?.businessFunction || null);
  const [servesGoal, setServesGoal] = useState(initial?.servesGoal ? String(initial.servesGoal) : null);
  const [kind, setKind] = useState(initial?.kind || "project");
  const [busy, setBusy] = useState(false);
  const badRange = isInvalidRange(startDate, endDate);
  const showFunction = functions.length > 0 || Boolean(initial?.businessFunction);
  const sizeTip = (
    <HelpTip align="start">
      A project goes through Plan → Schedule → Control and counts toward the two projects at a time. A quick job is a short
      checklist: no schedule, not counted.
    </HelpTip>
  );

  return (
    <form
      className={bare ? "space-y-3" : "rounded-xl border border-edge bg-surface-2/60 p-3 space-y-2"}
      onSubmit={async (e) => {
        e.preventDefault();
        if (!name.trim() || badRange) return;
        setBusy(true);
        try {
          await onSubmit({
            name: name.trim(),
            description: description.trim(),
            status,
            startDate: startDate || null,
            endDate: endDate || null,
            ...(showFunction ? { businessFunction } : {}),
            ...(signedIn ? { servesGoal } : {}),
            kind,
          });
        } finally {
          setBusy(false);
        }
      }}
    >
      <input
        value={name}
        onChange={(e) => setName(e.target.value)}
        placeholder="Project name"
        aria-label="Project name"
        className={inputClass}
        maxLength={80}
        autoFocus
      />
      <textarea
        value={description}
        onChange={(e) => setDescription(e.target.value)}
        placeholder="Description (optional)"
        aria-label="Description"
        rows={2}
        maxLength={500}
        className={`${inputClass} resize-y`}
      />
      {showFunction || signedIn ? (
        <div className={`grid gap-2 ${showFunction && signedIn ? "sm:grid-cols-2" : ""}`}>
          {showFunction ? (
            <div className="min-w-0">
              <span className="flex items-center min-h-5 text-xs font-medium text-fg-muted mb-1">Function</span>
              <FunctionSelect value={businessFunction} onChange={setBusinessFunction} functions={functions} />
            </div>
          ) : null}
          {signedIn ? (
            <div className="min-w-0">
              <span className="flex items-center gap-1.5 text-xs font-medium text-fg-muted mb-1">
                Goal
                <HelpTip align="start">
                  The area goal this project works toward. A goal&apos;s progress counts the projects that serve it.
                </HelpTip>
              </span>
              <GoalSelect value={servesGoal} onChange={setServesGoal} goals={goals} areaId={areaId} />
            </div>
          ) : null}
        </div>
      ) : null}
      <div className={bare ? "grid grid-cols-2 gap-x-2 gap-y-3" : "flex flex-wrap items-center gap-x-3 gap-y-2"}>
        <div className={bare ? "col-span-2 sm:col-span-1 min-w-0" : "flex items-center gap-1.5"}>
          {bare ? (
            <span className="flex items-center gap-1.5 text-xs font-medium text-fg-muted mb-1">Size {sizeTip}</span>
          ) : null}
          <Segmented value={kind} options={KINDS} onChange={setKind} label="Size" size={bare ? "md" : "sm"} />
          {bare ? null : sizeTip}
        </div>
        <div className={bare ? "col-span-2 sm:col-span-1 min-w-0" : "flex items-center gap-1.5 text-xs text-fg-muted"}>
          {bare ? <span className="flex items-center min-h-5 text-xs font-medium text-fg-muted mb-1">Status</span> : "Status"}
          {bare ? (
            <Dropdown
              value={status}
              onChange={setStatus}
              options={STATUS_OPTIONS}
              block
              menuLabel="Status"
              triggerClassName="rounded-lg! bg-surface-2! px-2! py-1.5! hover:border-edge-strong"
            />
          ) : (
            <SmallDropdown value={status} onChange={setStatus} options={STATUS_OPTIONS} menuLabel="Status" align="start" />
          )}
        </div>
        <label className={bare ? "block min-w-0" : "flex items-center gap-1.5 text-xs text-fg-muted"}>
          {bare ? <span className={labelClass}>Start</span> : "Start"}
          <input type="date" value={startDate} onChange={(e) => setStartDate(e.target.value)} className={bare ? inputClass : smallInputClass} />
        </label>
        <label className={bare ? "block min-w-0" : "flex items-center gap-1.5 text-xs text-fg-muted"}>
          {bare ? <span className={labelClass}>End</span> : "End"}
          <input
            type="date"
            value={endDate}
            onChange={(e) => setEndDate(e.target.value)}
            className={bare ? inputClass : smallInputClass}
            min={startDate || undefined}
          />
        </label>
        {badRange ? <span className={`text-xs text-danger ${bare ? "col-span-2" : ""}`}>End is before start.</span> : null}
        <div className={bare ? "col-span-2 flex justify-end gap-2 pt-1" : "ml-auto flex gap-2"}>
          <button
            type="button"
            className="px-3 py-1.5 rounded-lg bg-surface-2 border border-edge text-fg text-sm hover:bg-surface-hover"
            onClick={onCancel}
          >
            Cancel
          </button>
          <button
            type="submit"
            className="px-3 py-1.5 rounded-lg bg-primary hover:bg-primary-hover text-primary-fg text-sm disabled:opacity-50"
            disabled={!name.trim() || badRange || busy}
          >
            {busy ? "Saving…" : submitLabel}
          </button>
        </div>
      </div>
    </form>
  );
}

let dragId = null;

function ProjectsTab({ project, milestones, tasks, goals, studio, actions, onSuggestMilestones, onSuggestTasks }) {
  const [adding, setAdding] = useState(false);
  const [editingId, setEditingId] = useState(null);
  const sorted = useMemo(() => [...milestones].sort(compareMilestones), [milestones]);
  const functions = areaFunctions(project, studio);
  const coreIds = new Set(functions.filter((f) => f.core).map((f) => f.id));
  const signedIn = isSignedIn();
  const formProps = { functions, goals, areaId: project._id, signedIn };

  const reorder = (fromId, toId) => {
    if (fromId === toId) return;
    const ids = sorted.map((m) => String(m._id));
    const from = ids.indexOf(fromId);
    const to = ids.indexOf(toId);
    if (from < 0 || to < 0) return;
    ids.splice(from, 1);
    ids.splice(to, 0, fromId);
    actions.reorderMilestones(project._id, ids);
  };
  const moveBy = (id, delta) => {
    const ids = sorted.map((m) => String(m._id));
    const from = ids.indexOf(id);
    const to = from + delta;
    if (from < 0 || to < 0 || to >= ids.length) return;
    ids.splice(from, 1);
    ids.splice(to, 0, id);
    actions.reorderMilestones(project._id, ids);
  };

  const actionClass = "px-2 py-0.5 rounded-md text-xs text-fg-muted hover:bg-surface-hover hover:text-fg disabled:opacity-30";

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          className="px-3 py-1.5 rounded-lg bg-surface-2 border border-edge text-sm font-medium hover:bg-surface-hover"
          onClick={() => {
            setEditingId(null);
            setAdding(true);
          }}
        >
          + Add project
        </button>
        <Locked feature="ai_project_planning">
          <button
            type="button"
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-primary-soft text-primary text-sm font-medium hover:bg-surface-hover"
            onClick={onSuggestMilestones}
          >
            <IconSparkle className="w-4 h-4" />
            Suggest projects
          </button>
        </Locked>
      </div>

      {adding ? (
        <ProjectForm
          {...formProps}
          submitLabel="Add project"
          onCancel={() => setAdding(false)}
          onSubmit={async (data) => {
            await actions.createMilestone(project._id, data);
            setAdding(false);
          }}
        />
      ) : null}

      {sorted.length ? (
        <div className="space-y-1.5">
          {sorted.map((m, idx) => {
            const id = String(m._id);
            const progress = milestoneProgress(m, tasks);
            const done = m.status === "completed";
            const goal = m.servesGoal ? goals.find((g) => sameId(g._id, m.servesGoal)) : null;
            if (editingId === id) {
              return (
                <ProjectForm
                  key={id}
                  {...formProps}
                  initial={m}
                  onCancel={() => setEditingId(null)}
                  onSubmit={async (data) => {
                    await actions.updateMilestone(m, data);
                    setEditingId(null);
                  }}
                />
              );
            }
            return (
              <div
                key={id}
                className="group rounded-xl border border-edge bg-surface-2/40 px-2.5 py-2"
                draggable
                onDragStart={(e) => {
                  dragId = id;
                  e.dataTransfer.effectAllowed = "move";
                  e.dataTransfer.setData("text/plain", `milestone:${id}`);
                }}
                onDragOver={(e) => {
                  if (!dragId) return;
                  e.preventDefault();
                  e.dataTransfer.dropEffect = "move";
                }}
                onDrop={(e) => {
                  if (!dragId) return;
                  e.preventDefault();
                  const from = dragId;
                  dragId = null;
                  reorder(from, id);
                }}
              >
                {/* Line 1: grip, tick, name, chips, status */}
                <div className="flex items-center gap-2">
                  <span className="cursor-grab text-fg-subtle shrink-0 hidden sm:inline" aria-hidden="true">
                    <IconGrip className="w-4 h-4" />
                  </span>
                  <MilestoneToggle
                    completed={done}
                    onToggle={() => actions.updateMilestone(m, { status: done ? "active" : "completed" })}
                  />
                  <div className="flex-1 min-w-0 flex flex-wrap items-center gap-x-2 gap-y-1">
                    <span
                      className={`min-w-0 max-w-full text-sm font-semibold truncate ${
                        done ? "text-fg-subtle line-through" : "text-fg"
                      }`}
                    >
                      <span className="text-[11px] font-semibold text-fg-subtle mr-1">{idx + 1}.</span>
                      {m.name}
                    </span>
                    <FunctionChip id={m.businessFunction} core={coreIds.has(m.businessFunction)} />
                    <GoalChip goal={goal} />
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <span className="hidden sm:inline text-[10px] text-fg-subtle tabular-nums">{progress.percent}%</span>
                    <SmallDropdown
                      value={m.status}
                      onChange={(v) => actions.updateMilestone(m, { status: v })}
                      options={STATUS_OPTIONS}
                      menuLabel={`Status of ${m.name}`}
                    />
                  </div>
                </div>
                {m.description ? <div className="text-xs text-fg-muted mt-1 line-clamp-1 sm:pl-12">{m.description}</div> : null}
                <div className="mt-1.5 sm:pl-12">
                  <ProgressBar percent={progress.percent} status={m.status} />
                </div>
                {/* Line 2: dates, meta and actions */}
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1 mt-1.5 sm:pl-12">
                  <label className="flex items-center gap-1 text-[11px] text-fg-subtle">
                    Start
                    <input
                      type="date"
                      value={toDateInput(m.startDate)}
                      max={toDateInput(m.endDate) || undefined}
                      onChange={(e) => actions.updateMilestone(m, { startDate: e.target.value || null })}
                      className={smallInputClass}
                      aria-label="Start date"
                    />
                  </label>
                  <label className="flex items-center gap-1 text-[11px] text-fg-subtle">
                    End
                    <input
                      type="date"
                      value={toDateInput(m.endDate)}
                      min={toDateInput(m.startDate) || undefined}
                      onChange={(e) => actions.updateMilestone(m, { endDate: e.target.value || null })}
                      className={smallInputClass}
                      aria-label="End date"
                    />
                  </label>
                  <MilestoneMeta milestone={m} progress={progress} />
                  <div className="flex flex-wrap items-center gap-0.5 ml-auto -mr-1">
                    <button
                      type="button"
                      className={actionClass}
                      onClick={() => {
                        setAdding(false);
                        setEditingId(id);
                      }}
                    >
                      Edit
                    </button>
                    <Locked feature="ai_project_planning">
                      <button
                        type="button"
                        className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-xs text-primary hover:bg-surface-hover"
                        onClick={() => onSuggestTasks(m)}
                      >
                        <IconSparkle className="w-3.5 h-3.5" />
                        Suggest tasks
                      </button>
                    </Locked>
                    <button
                      type="button"
                      className={actionClass}
                      onClick={() => moveBy(id, -1)}
                      disabled={idx === 0}
                      aria-label={`Move ${m.name} up`}
                    >
                      ↑
                    </button>
                    <button
                      type="button"
                      className={actionClass}
                      onClick={() => moveBy(id, 1)}
                      disabled={idx === sorted.length - 1}
                      aria-label={`Move ${m.name} down`}
                    >
                      ↓
                    </button>
                    <button
                      type="button"
                      className="px-2 py-0.5 rounded-md text-xs text-danger hover:bg-danger-soft"
                      onClick={() => actions.deleteMilestone(m)}
                    >
                      Delete
                    </button>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      ) : !adding ? (
        <div className="rounded-xl border border-dashed border-edge px-4 py-6 text-center text-sm text-fg-subtle">
          No projects yet. Add one by hand or let the AI suggest them for this area.
        </div>
      ) : null}
    </div>
  );
}

/* ── Tasks tab ───────────────────────────────────────── */

function TasksTab({ milestones, tasks, actions, onSuggestTasks, areaColor = null }) {
  const sorted = useMemo(() => [...milestones].sort(compareMilestones), [milestones]);
  const [showCompleted, setShowCompleted] = useState(false);
  const topLevel = useMemo(
    () =>
      tasks
        .filter((t) => !t.parentTask && (showCompleted || !t.completed))
        .sort(compareTasksByOrder),
    [tasks, showCompleted],
  );
  const groups = useMemo(() => {
    const map = new Map();
    for (const t of topLevel) {
      const key = idOf(t.milestone) || "";
      const list = map.get(key) || [];
      list.push(t);
      map.set(key, list);
    }
    return map;
  }, [topLevel]);

  const projectOptions = useMemo(
    () => [
      { value: "", label: "Outside a project", colorClass: "border border-edge-strong", icon: IconTask },
      ...sorted.map((m) => ({ value: String(m._id), label: m.name, colorClass: getProjectColorMeta(areaColor).swatchClass, icon: IconProject })),
    ],
    [sorted, areaColor],
  );

  const sections = [
    ...sorted.map((m) => ({ key: String(m._id), milestone: m, tasks: groups.get(String(m._id)) || [] })),
    { key: "", milestone: null, tasks: groups.get("") || [] },
  ];

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 text-xs text-fg-muted">
          Move tasks between projects
          <HelpTip align="start">Pick a project for each task. Subtasks follow their parent.</HelpTip>
        </div>
        <label className="flex items-center gap-1.5 text-xs text-fg-muted whitespace-nowrap">
          <input type="checkbox" checked={showCompleted} onChange={(e) => setShowCompleted(e.target.checked)} />
          Show completed
        </label>
      </div>
      {sections.map((s) => (
        <div key={s.key || "outside"}>
          <div className="flex items-center gap-2 py-1">
            <h4 className="min-w-0 text-sm font-semibold text-fg truncate">{s.milestone ? s.milestone.name : "Outside a project"}</h4>
            <span className="text-xs text-fg-subtle tabular-nums">{s.tasks.length}</span>
            <div className="flex-1 min-w-4 h-px bg-edge" />
            {s.milestone ? (
              <Locked feature="ai_project_planning">
                <button
                  type="button"
                  className="shrink-0 whitespace-nowrap inline-flex items-center gap-1 text-[11px] font-medium text-primary hover:text-primary-hover"
                  onClick={() => onSuggestTasks(s.milestone)}
                >
                  <IconSparkle className="w-3 h-3" />
                  Suggest tasks
                </button>
              </Locked>
            ) : null}
          </div>
          {s.tasks.length ? (
            <div className="space-y-0.5">
              {s.tasks.map((t) => (
                <div key={t._id} className="flex items-center gap-2 px-2 py-1 rounded-md hover:bg-surface-hover">
                  <div className={`flex-1 min-w-0 text-sm truncate ${t.completed ? "text-fg-subtle line-through" : "text-fg"}`}>
                    {t.title}
                  </div>
                  <SmallDropdown
                    value={idOf(t.milestone) || ""}
                    onChange={(v) => actions.setTaskMilestone(t, v || null)}
                    options={projectOptions}
                    menuLabel={`Project for ${t.title}`}
                    className="max-w-[50%] min-w-0 shrink-0"
                  />
                </div>
              ))}
            </div>
          ) : (
            <div className="px-2 py-1.5 text-xs text-fg-subtle italic">No tasks</div>
          )}
        </div>
      ))}
    </div>
  );
}

/* ── Modal ───────────────────────────────────────────── */

export default function ProjectManageModal({
  open,
  project,
  milestones = [],
  tasks = [],
  goals = [],
  initialTab = "project",
  onClose,
  actions,
}) {
  const [tab, setTab] = useState(initialTab);
  const [suggest, setSuggest] = useState(null); // { kind, milestone }
  const studio = useStudioOrgs();

  useEffect(() => {
    if (open) setTab(initialTab);
  }, [open, initialTab, project?._id]);

  if (!project) return null;
  const colorMeta = getProjectColorMeta(project.headerColor);

  return (
    <>
      <ModalShell
        open={open}
        onClose={onClose}
        title={
          <span className="inline-flex items-center gap-2">
            <IconArea className={`w-4 h-4 shrink-0 ${colorMeta.textClass}`} />
            {project.name}
          </span>
        }
        subtitle="Area, projects and tasks"
        size="lg"
      >
        <div className="sticky top-0 z-10 bg-surface border-b border-edge px-5 pt-2">
          <div className="inline-flex gap-1 p-1 rounded-xl bg-surface-2 border border-edge mb-2">
            {TABS.map((t) => (
              <button
                key={t.key}
                type="button"
                onClick={() => setTab(t.key)}
                aria-pressed={tab === t.key}
                className={`px-3 py-1 rounded-lg text-sm font-medium transition-colors ${
                  tab === t.key ? "bg-primary-soft text-primary" : "text-fg-muted hover:bg-surface-hover"
                }`}
              >
                {t.label}
              </button>
            ))}
          </div>
        </div>
        <div className="px-4 sm:px-5 py-4">
          {tab === "project" ? (
            <AreaTab
              project={project}
              milestones={milestones}
              tasks={tasks}
              studio={studio}
              actions={actions}
              onClose={onClose}
            />
          ) : tab === "milestones" ? (
            <ProjectsTab
              project={project}
              milestones={milestones}
              tasks={tasks}
              goals={goals}
              studio={studio}
              actions={actions}
              onSuggestMilestones={() => setSuggest({ kind: "milestones" })}
              onSuggestTasks={(m) => setSuggest({ kind: "tasks", milestone: m })}
            />
          ) : (
            <TasksTab
              areaColor={project.headerColor}
              milestones={milestones}
              tasks={tasks}
              actions={actions}
              onSuggestTasks={(m) => setSuggest({ kind: "tasks", milestone: m })}
            />
          )}
        </div>
      </ModalShell>

      <SuggestDialog
        open={Boolean(suggest)}
        kind={suggest?.kind || "milestones"}
        project={project}
        milestone={suggest?.milestone || null}
        milestones={milestones}
        tasks={tasks}
        onClose={() => setSuggest(null)}
        onConfirm={(payload) =>
          suggest?.kind === "tasks"
            ? actions.addStructure(project._id, {
                milestoneId: suggest.milestone?._id || null,
                tasks: payload.tasks,
              })
            : actions.addStructure(project._id, { milestones: payload.milestones })
        }
      />
    </>
  );
}
