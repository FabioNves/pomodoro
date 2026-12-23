"use client";

// The Plan, a view of Operations → Areas (?view=plan, one area with &only=):
// every area's open work on one Gantt chart, from today. The groups come from GET /api/business/schedule: areas
// (Planner projects) with their Planner tasks, grouped by project (milestone),
// plus any business with no area and its old work items. The schedule comes from planSchedule() in
// src/lib/business/engine.js: the critical path (CPM) of each business, then
// one person working through everything in turn, critical work first. (The
// engine can also run tasks side by side, `mode: "parallel"`; nothing uses it
// until a task can say who does it.) Hours of work become dates through the
// plan settings (hours a day, working days), saved per user.
//
// A project is one bar from its first task to its last, with its tasks
// folded; opening it draws them in place, under the same days as the other
// projects. Projects | Tasks folds or opens them all.
//
// The chart itself is PlanGantt: a name | hours table beside the bars, each
// area's colour with its projects in shades of it, arrows for tasks that
// wait on others, a project filled as far as it is done, the dates the user
// typed as diamonds, and hover cards with the details (90% dates, chances,
// which tasks are done). This file owns the data, the schedule, the filter
// and the dialogs (Speed up, Studio).
//
// Showing one area only hides the others: the schedule is always worked out
// from everything, as one person's time is shared by all of it.

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import toast from "react-hot-toast";
import { businessApi } from "@/lib/business/client";
import { planSchedule, daysBetween, normaliseEstimate } from "@/lib/business/engine";
import { planInputOf } from "@/lib/business/planGroups";
import { localDay, shortDate, weekdayDate } from "@/lib/business/dates";
import { Segmented } from "@/components/notebook/notebookUi";
import { ActionButton, Panel, Spinner, IconAlert } from "@/components/business/businessUi";
import { HelpTip } from "@/components/business/IdeaTasks";
import { OutLink } from "@/components/business/LinkField";
import StudioStatusDialog from "@/components/business/StudioStatusDialog";
import CrashDialog from "@/components/business/CrashDialog";
import { studioOrgFor, studioSummary } from "@/lib/business/studio";
import { IconArea, IconProject, IconTask } from "@/components/areas/AreaIcons";
import PlanAreasRow, { areaSummaries } from "@/components/business/PlanAreasRow";
import PlanGantt, { ZOOMS, LINE_MODES, usePlanZoomDefault, usePlanLines } from "@/components/business/PlanGantt";

const HOURS = [1, 2, 3, 4, 5, 6, 8].map((h) => ({ value: h, label: `${h} h`, title: `${h} hours a day` }));
const WEEKS = [
  { value: "1,2,3,4,5", label: "Mon–Fri" },
  { value: "1,2,3,4,5,6", label: "Mon–Sat" },
  { value: "0,1,2,3,4,5,6", label: "Every day" },
];
const VIEWS = [
  { value: "areas", label: "Areas", Icon: IconArea },
  { value: "projects", label: "Projects", Icon: IconProject },
  { value: "tasks", label: "Tasks", Icon: IconTask },
];
/** The chance of making a target, as words and a colour. */
function chanceTone(chance) {
  if (chance >= 0.9) return "border-success/40 bg-success/10 text-success";
  if (chance >= 0.5) return "border-warning/40 bg-warning/10 text-warning";
  return "border-danger/40 bg-danger/10 text-danger";
}
const percent = (chance) => (chance > 0.995 ? ">99%" : chance < 0.005 ? "<1%" : `${Math.round(chance * 100)}%`);

/** The "done by" date of a business: a chip with the chance, a date field while editing. */
function TargetChip({ business, onSave }) {
  const [editing, setEditing] = useState(false);
  const [value, setValue] = useState("");
  const skip = useRef(false);
  const open = () => {
    setValue(business.target || "");
    skip.current = false;
    setEditing(true);
  };
  // Saved when the field is left, so typing a year digit by digit does not save odd dates.
  const commit = () => {
    setEditing(false);
    if (skip.current) return;
    if (/^(19|20)\d{2}-\d{2}-\d{2}$/.test(value) && value !== business.target) onSave(value);
  };
  if (editing) {
    return (
      <span className="flex items-center gap-1">
        <input
          type="date"
          autoFocus
          value={value}
          onChange={(e) => setValue(e.target.value)}
          onBlur={commit}
          onKeyDown={(e) => {
            if (e.key === "Enter") e.currentTarget.blur();
            if (e.key === "Escape") {
              skip.current = true;
              e.currentTarget.blur();
            }
          }}
          className="px-2 py-0.5 rounded-md bg-surface-2 border border-edge text-xs text-fg outline-none focus:border-focus"
          aria-label={`Done by date for ${business.name}`}
        />
        {business.target ? (
          <button
            type="button"
            onMouseDown={(e) => {
              e.preventDefault();
              skip.current = true;
            }}
            onClick={() => {
              setEditing(false);
              onSave(null);
            }}
            className="px-2 py-0.5 rounded-md text-xs text-fg-muted hover:text-fg hover:bg-surface-hover"
          >
            Clear
          </button>
        ) : null}
      </span>
    );
  }
  if (!business.target) {
    return (
      <button type="button" onClick={open} className="px-2 py-0.5 rounded-full text-xs text-fg-subtle hover:text-fg hover:bg-surface-hover whitespace-nowrap">
        + Done by…
      </button>
    );
  }
  return (
    <button
      type="button"
      onClick={open}
      className={`px-2 py-0.5 rounded-full border text-xs font-semibold whitespace-nowrap tabular-nums ${chanceTone(business.chance ?? 1)}`}
      title={`Chance of being done by the end of ${weekdayDate(business.target)}`}
    >
      By {shortDate(business.target)} · {percent(business.chance ?? 1)}
    </button>
  );
}

const MAX_DAYS = 400;
// Shown when its row is pointed at or focused; always where there is no pointer.
const ON_HOVER = "opacity-0 group-hover:opacity-100 focus-within:opacity-100 focus:opacity-100 [@media(hover:none)]:opacity-100 transition-opacity";

/** A label and its control, one line of the filter. */
function FilterRow({ label, children }) {
  return (
    <div className="flex flex-col sm:flex-row sm:items-center gap-1.5 sm:gap-3">
      <span className="sm:w-28 shrink-0 text-sm text-fg-muted">{label}</span>
      <div className="min-w-0">{children}</div>
    </div>
  );
}

function IconSliders({ className = "" }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" className={className} aria-hidden="true">
      <path d="M4 7h9M19 7h1M4 17h1M11 17h9" />
      <circle cx="16" cy="7" r="2.5" />
      <circle cx="8" cy="17" r="2.5" />
    </svg>
  );
}

/** Where a list of rows starts and ends on the chart; null when none has a time. */
function spanOfRows(rows) {
  const timed = rows.filter((row) => row.hours > 0);
  if (!timed.length) return null;
  const first = timed.reduce((x, y) => (y.startOffset < x.startOffset ? y : x));
  const last = timed.reduce((x, y) => (y.endOffset > x.endOffset ? y : x));
  return { start: first.startOffset, end: last.endOffset, startDay: first.startDay, endDay: last.endDay };
}

export default function PlanApp({
  level = "areas", // areas | projects | tasks, from the URL (AreasApp)
  onLevel,
  only = null,
  onOnly,
  onShowArea = null, // an area card: that area's projects
  onOpenProject = null,
  onOpenArea = null,
  areas = null,
  version = 0,
}) {
  const [data, setData] = useState(null);
  const [loadError, setLoadError] = useState(null);
  const [collapsed, setCollapsed] = useState({}); // areas folded away
  // How much it shows (`level`, in the URL): "areas" is the area cards over
  // the chart with every area folded to its row, "projects" the chart with
  // one bar per project until opened, "tasks" the chart with them all open.
  // `opened` holds the projects opened or folded by hand since, `areasOpen`
  // the areas opened by hand in "areas".
  const view = level;
  const [areasOpen, setAreasOpen] = useState({});
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [opened, setOpened] = useState({});
  // The zoom opens at the device's default (Filter → Opens in); the toolbar
  // changes it for this visit only.
  const [zoomDefault, setZoomDefault] = usePlanZoomDefault();
  const [zoomPick, setZoom] = useState(null);
  const zoom = zoomPick || zoomDefault;
  const [lines, setLines] = usePlanLines();
  useEffect(() => {
    setOpened({});
    setAreasOpen({});
  }, [level]);
  // movez-studio status (read only); the Plan works without it.
  const [studio, setStudio] = useState(null);
  const [studioOpen, setStudioOpen] = useState(null);
  const [crashFor, setCrashFor] = useState(null);
  const today = localDay();

  const load = useCallback(async () => {
    setLoadError(null);
    try {
      setData(await businessApi("/api/business/schedule"));
    } catch (e) {
      setLoadError(e.message || "Could not load the timeline.");
    }
  }, []);

  // A change made in the project window (AreasApp) moves the schedule.
  useEffect(() => {
    if (version) load();
  }, [version, load]);

  useEffect(() => {
    load();
    businessApi("/api/business/studio")
      .then(setStudio)
      .catch(() => setStudio(null));
  }, [load]);

  const groupOf = (id) => data?.businesses.find((b) => b.id === id) || null;

  // The Studio org of a group's linked business (none without one).
  const orgOf = (id) => {
    const group = groupOf(id);
    if (!studio?.connected || !group?.businessId) return null;
    return studioOrgFor({ name: group.businessName || group.name, studioOrg: group.studioOrg }, studio.orgs);
  };

  // Where each row comes from: a Planner task or an old work item.
  const sourceById = useMemo(() => new Map((data?.items || []).map((item) => [item.id, item])), [data]);

  // The "done by" date lives on the group's linked business.
  const saveTarget = async (groupId, target) => {
    const businessId = groupOf(groupId)?.businessId;
    if (!businessId) return;
    try {
      const res = await businessApi("/api/business", { method: "PATCH", body: { id: businessId, target } });
      setData((prev) => ({
        ...prev,
        businesses: prev.businesses.map((b) => (b.businessId === businessId ? { ...b, target: res.business.target } : b)),
      }));
    } catch (e) {
      toast.error(e.message || "Could not save the date.");
    }
  };

  const saveSettings = async (patch) => {
    const before = data.settings;
    setData((prev) => ({ ...prev, settings: { ...prev.settings, ...patch } }));
    try {
      const res = await businessApi("/api/business/schedule", { method: "PUT", body: patch });
      setData((prev) => ({ ...prev, settings: res.settings }));
    } catch (e) {
      setData((prev) => ({ ...prev, settings: before }));
      toast.error(e.message || "Could not save the setting.");
    }
  };

  // An area with nothing to plan yet is not in the list: show them all.
  const filter = only && groupOf(only) ? only : "all";
  const planInput = useMemo(() => (data ? planInputOf(data, today) : null), [data, today]);
  const plan = useMemo(() => (planInput ? planSchedule(planInput) : null), [planInput]);

  // Saves the rushed estimates the Speed-up dialog worked out.
  const applyCrash = async (estimates) => {
    try {
      const saved = await Promise.all(
        [...estimates].map(async ([id, estimate]) => {
          const isTask = sourceById.get(id)?.source === "task";
          const res = await businessApi(isTask ? "/api/business/tasks" : "/api/business/items", {
            method: "PATCH",
            body: { id, estimate: normaliseEstimate(estimate) },
          });
          return [id, (isTask ? res.task : res.item)?.estimate ?? normaliseEstimate(estimate)];
        }),
      );
      const byId = new Map(saved);
      setData((prev) => ({ ...prev, items: prev.items.map((item) => (byId.has(item.id) ? { ...item, estimate: byId.get(item.id) } : item)) }));
      toast.success(`Rushed times saved on ${saved.length} task${saved.length === 1 ? "" : "s"}.`);
      return true;
    } catch (e) {
      toast.error(e.message || "Could not save the times.");
      load();
      return false;
    }
  };

  if (loadError) {
    return (
      <Panel className="p-5 flex items-center gap-3">
        <IconAlert className="w-5 h-5 text-danger shrink-0" />
        <p className="flex-1 text-sm text-fg">{loadError}</p>
        <ActionButton size="sm" onClick={load}>
          Try again
        </ActionButton>
      </Panel>
    );
  }
  if (!data || !plan) {
    return (
      <div className="flex items-center justify-center gap-2 py-16 text-sm text-fg-muted">
        <Spinner className="w-4 h-4" /> Working out the plan…
      </div>
    );
  }

  const { settings } = data;
  const shown = plan.businesses.filter((b) => filter === "all" || b.id === filter);
  const shownIds = new Set(shown.map((b) => b.id));
  const shownRows = plan.rows.filter((row) => shownIds.has(row.business));
  const datesOfRow = (row) => sourceById.get(row.id)?.dates || null;
  // Tasks without a time take none, so they are left off the chart unless
  // they have dates or their project is opened by hand.
  const visible = shownRows.filter((row) => !row.missing || datesOfRow(row));
  const projectById = new Map((data.projects || []).map((p) => [p.id, p]));
  const projects = plan.projects
    .filter((p) => shownIds.has(p.business))
    .map((p) => ({ ...p, dates: projectById.get(p.id)?.dates || null, progress: projectById.get(p.id)?.progress || null }));

  // Each area's projects as blocks: its span, and its tasks while it is open.
  // Work outside a project is a block too, once there is more than one.
  // (Opened by the Tasks view, it needs a task to show: see "without time".)
  const isOpen = (id, rows) => opened[id] ?? (view === "tasks" && rows.some((row) => visible.includes(row)));
  const toggleBlock = (block) => setOpened((prev) => ({ ...prev, [block.id]: !block.open }));
  const blockOf = (block, rows) => {
    const span = spanOfRows(rows);
    return {
      ...block,
      rows,
      span,
      open: rows.length > 0 && isOpen(block.id, rows),
      hours: rows.reduce((sum, row) => sum + row.hours, 0),
      missing: rows.filter((row) => row.missing).length,
      late: Boolean(block.target && span && span.endDay > block.target),
    };
  };
  const blocksByGroup = new Map(
    shown.map((group) => {
      const mine = shownRows.filter((row) => row.business === group.id);
      const own = projects.filter((p) => p.business === group.id);
      const known = new Set(own.map((p) => p.id));
      const loose = mine.filter((row) => !known.has(row.project));
      const blocks = own.map((p) => blockOf(p, mine.filter((row) => row.project === p.id))).filter((b) => b.rows.length || b.dates);
      if (loose.length > 1) blocks.push(blockOf({ id: `outside-${group.id}`, name: "Outside a project", loose: true }, loose));
      return [group.id, { blocks, single: loose.length === 1 ? loose : [] }];
    }),
  );
  /** What is drawn under an area: { block } headers and { row } tasks. */
  const entriesOf = (groupId) => {
    const { blocks, single } = blocksByGroup.get(groupId);
    return [
      ...blocks.flatMap((block) => [
        { block },
        // Opened by hand: every task, also the ones without a time.
        ...(block.open ? block.rows.filter((row) => opened[block.id] || visible.includes(row)).map((row) => ({ row })) : []),
      ]),
      ...single.filter((row) => visible.includes(row)).map((row) => ({ row })),
    ];
  };
  const groups = shown.filter((b) => entriesOf(b.id).length || groupOf(b.id)?.dates);
  const typedEnds = [...shown.map((b) => groupOf(b.id)?.dates), ...projects.map((p) => p.dates), ...visible.map(datesOfRow)]
    .filter(Boolean)
    .map((dates) => daysBetween(today, dates.end) + 1);
  const targetOffset = (day) => (day ? daysBetween(today, day) + 1 : null);
  const daysOfWork = Math.max(
    7,
    Math.ceil(
      Math.max(
        0,
        ...shownRows.map((r) => r.endOffset),
        ...shown.filter((b) => b.open).map((b) => Math.max(b.finish90Offset, Math.min(targetOffset(b.target) ?? 0, MAX_DAYS))),
        ...typedEnds.map((end) => Math.min(end, MAX_DAYS)),
      ),
    ) + 2,
  );
  const working = new Set(settings.workdays);
  // A task opens its area; an old checklist item (not moved yet) the areas.
  const rowHref = (row) => {
    const source = sourceById.get(row.id);
    return source?.source === "task" && (source.areaId || row.business)
      ? `/operations?section=areas&view=area&area=${source.areaId || row.business}`
      : "/operations?section=areas";
  };
  // Clicking a project or a task opens the project's window (an area's only:
  // an old checklist item keeps its link).
  const openerOfBlock = (block, group) => {
    const areaId = groupOf(group.id)?.areaId;
    return onOpenProject && areaId ? () => onOpenProject({ areaId, projectId: block.loose ? null : block.id }) : null;
  };
  const openerOfRow = (row) => {
    const source = sourceById.get(row.id);
    const areaId = source?.source === "task" ? source.areaId || row.business : null;
    return onOpenProject && areaId ? () => onOpenProject({ areaId, projectId: row.project || null, taskId: row.id }) : null;
  };
  // What the chart gets: the schedule, filters, folding and openers.
  const timeline = {
    groups,
    entriesOf,
    blocksOf: (id) => blocksByGroup.get(id),
    projectsAll: data.projects || [],
    rowById: new Map(plan.rows.map((row) => [row.id, row])),
    dependencies: data.dependencies || [],
    groupColor: (id) => groupOf(id)?.color || null,
    groupDates: (id) => groupOf(id)?.dates || null,
    toggleBlock,
    collapsed: view === "areas" ? Object.fromEntries(groups.map((g) => [g.id, !areasOpen[g.id]])) : collapsed,
    toggleGroup: (id) =>
      view === "areas" ? setAreasOpen((prev) => ({ ...prev, [id]: !prev[id] })) : setCollapsed((prev) => ({ ...prev, [id]: !prev[id] })),
    today,
    settings,
    working,
    daysOfWork,
    datesOfRow,
    rowHref,
    openerOfBlock,
    openerOfRow,
  };
  // An area's "done by" date, Speed up, Studio and link, on its row in the chart.
  const areaExtras = (group) => (
          <span className="flex items-center gap-2 text-xs text-fg-muted whitespace-nowrap tabular-nums">
            {groupOf(group.id)?.businessId ? (
              <span className={group.target ? "" : ON_HOVER}>
                <TargetChip business={group} onSave={(target) => saveTarget(group.id, target)} />
              </span>
            ) : null}
            {groupOf(group.id)?.businessId && group.target && group.chance != null && group.chance < 0.9 ? (
              <button
                type="button"
                onClick={() => setCrashFor(group.id)}
                className="px-2 py-0.5 rounded-full border border-edge bg-surface-2 text-xs font-semibold text-fg hover:border-edge-strong whitespace-nowrap"
              >
                Speed up
              </button>
            ) : null}
            {orgOf(group.id) ? (
              <button
                type="button"
                onClick={() => setStudioOpen(group.id)}
                title={studioSummary(orgOf(group.id)) || undefined}
                className={`px-2 py-0.5 rounded-full border border-edge bg-surface-2 text-xs text-fg-muted hover:text-fg hover:border-edge-strong ${ON_HOVER}`}
              >
                Studio
              </button>
            ) : null}
            {group.link ? (
              <OutLink
                link={group.link}
                className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs text-primary hover:bg-surface-hover max-w-[12rem] ${ON_HOVER}`}
                aria-label={`Open ${group.link.label}`}
              />
            ) : null}
          </span>
  );

  return (
    <div className="space-y-3" data-testid="plan-app">
      <Panel className="p-3 flex flex-wrap items-center gap-2">
        <Segmented value={view} options={VIEWS} onChange={(next) => onLevel?.(next)} size="md" label="Show" />
        <span className="flex-1" />
        {filter !== "all" && view !== "areas" ? (
          // One area shown: say which, and undo it without opening the filter.
          <button
            type="button"
            onClick={() => onOnly?.(null)}
            className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full border border-primary/40 bg-primary-soft text-xs font-semibold text-primary whitespace-nowrap"
            aria-label={`Show all areas (now ${groupOf(filter)?.name})`}
          >
            <span className="max-w-[10rem] truncate">{groupOf(filter)?.name}</span>
            <span aria-hidden="true">✕</span>
          </button>
        ) : null}
        <Segmented value={zoom} options={ZOOMS} onChange={setZoom} size="md" label="Zoom" />
        {/* Built like Segmented (size md), so it lines up with Projects | Tasks. */}
        <div className="inline-flex items-center p-0.5 rounded-lg border border-edge bg-surface-2/80">
          <button
            type="button"
            onClick={() => setSettingsOpen((v) => !v)}
            aria-expanded={settingsOpen}
            aria-label="Filter: areas, hours, days and view"
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-sm font-semibold transition-colors ${
              settingsOpen ? "bg-primary-soft text-primary" : "text-fg-muted hover:text-fg"
            }`}
          >
            <IconSliders className="w-4 h-4" />
            <span className="hidden sm:inline">Filter</span>
          </button>
        </div>
        <HelpTip>
          Each project is one bar, from its first task to its last; lighter where you are on other work. Click it for its tasks. The bars are
          worked out from the time estimates, one thing at a time: work in progress first, then what holds up the rest. The thin line is
          the dates you set. Rest on a bar for its hours and the date you can be 90% sure of. Red tasks are critical: a delay
          there moves the end. Tasks without a time take none, so the plan ends too early. Showing one area only hides the others: their
          work still takes its time.
        </HelpTip>
        {settingsOpen ? (
          <div className="basis-full grid gap-2.5 pt-3 border-t border-edge" data-testid="plan-filter">
            {data.businesses.length > 1 ? (
              <FilterRow label="Areas">
                <Segmented
                  value={filter}
                  options={[{ value: "all", label: "All" }, ...data.businesses.map((b) => ({ value: b.id, label: b.name }))]}
                  onChange={(id) => onOnly?.(id === "all" ? null : id)}
                  size="md"
                  label="Areas"
                  className="flex-wrap"
                />
              </FilterRow>
            ) : null}
            <FilterRow label="Hours a day">
              <Segmented value={settings.hoursPerDay} options={HOURS} onChange={(hoursPerDay) => saveSettings({ hoursPerDay })} size="md" label="Hours a day" className="flex-wrap" />
            </FilterRow>
            <FilterRow label="Working days">
              <Segmented
                value={settings.workdays.join(",")}
                options={WEEKS}
                onChange={(value) => saveSettings({ workdays: value.split(",").map(Number) })}
                size="md"
                label="Working days"
                className="flex-wrap"
              />
            </FilterRow>
            <FilterRow label="Lines">
              <Segmented value={lines} options={LINE_MODES} onChange={setLines} size="md" label="Lines" className="flex-wrap" />
            </FilterRow>
            <FilterRow label="Opens in">
              <Segmented
                value={zoomDefault}
                options={ZOOMS}
                onChange={(z) => {
                  setZoomDefault(z);
                  setZoom(null);
                }}
                size="md"
                label="Opens in"
                className="flex-wrap"
              />
            </FilterRow>
          </div>
        ) : null}
      </Panel>

      {view === "areas" ? (
        // The areas at a glance: a card opens its projects on the chart (an
        // area with nothing on it, its page).
        <PlanAreasRow areas={areaSummaries(plan, data, areas)} onPick={(id) => (groupOf(id) || !onOpenArea ? onShowArea?.(id) : onOpenArea(id))} />
      ) : null}
      <Panel className="overflow-hidden">
        {groups.length ? (
          <PlanGantt t={timeline} zoom={zoom} lines={lines} areaExtras={areaExtras} />
        ) : (
          <p className="px-4 py-10 text-center text-sm text-fg-muted">
            {shownRows.length
              ? "The open tasks have no time estimate yet. Give them a time to see them here."
              : "No open work. Start an idea from an area's Inbox, or give tasks in an area a time estimate."}
          </p>
        )}
      </Panel>
      <CrashDialog
        business={crashFor ? groupOf(crashFor) : null}
        input={crashFor ? planInput : null}
        onApply={applyCrash}
        onClose={() => setCrashFor(null)}
      />
      <StudioStatusDialog
        business={studioOpen ? { ...groupOf(studioOpen), name: groupOf(studioOpen)?.businessName || groupOf(studioOpen)?.name } : null}
        org={studioOpen ? orgOf(studioOpen) : null}
        onClose={() => setStudioOpen(null)}
      />
    </div>
  );
}
