"use client";

// The Timeline's project window: clicking a project (or one of its tasks) in
// the chart opens it here, the same pane as on the area page (ProjectPane):
// tick tasks done, add, reorder and move them, change the status, edit the
// project, Suggest, Plan · Schedule · Control. A task it was opened from is
// pointed out. `target` is { areaId, projectId | null, taskId? }; no project
// is the area's work outside a project. AreasApp owns the data and the
// handlers; the Timeline reloads its schedule when the window closes.

import React, { useMemo, useState } from "react";
import ModalShell from "@/components/planner/ModalShell";
import { ProjectPane } from "@/components/planner/area/AreaSplit";
import ProjectFormModal from "@/components/planner/area/ProjectFormModal";
import { ProjectStepsDialog } from "@/components/planner/ProjectSteps";
import { groupAreaTasks, studioWorkOf } from "@/components/planner/area/AreaParts";
import { areaFunctions, orgOfArea } from "@/components/planner/ProjectLinks";
import { useStudioOrgs } from "@/components/planner/StudioAreaLink";
import { IconArea, areaText } from "@/components/areas/AreaIcons";
import { FUNCTIONS } from "@/lib/business/functions";
import { compareMilestones, idOf } from "@/lib/milestones";

const CORE = new Set(FUNCTIONS.filter((f) => f.core).map((f) => f.id));

export default function ProjectModal({
  target,
  area,
  milestones = [], // the area's
  tasks = [], // the area's
  goals = [],
  handlers,
  planDates = null,
  busy = false, // another window of the page is open on top
  onAddTask,
  onUpdateMilestone,
  onManageAll,
  onSuggestTasks,
  onOpenGoal,
  onOpenArea,
  onRefresh,
  onClose,
}) {
  const studio = useStudioOrgs();
  const [form, setForm] = useState(null); // the project being edited
  const [stepsFor, setStepsFor] = useState(null); // its id, for Plan · Schedule · Control
  const sorted = useMemo(() => [...milestones].sort(compareMilestones), [milestones]);
  const { groups, subtasksByParent } = useMemo(() => groupAreaTasks(tasks, milestones), [tasks, milestones]);
  const studioWork = useMemo(() => studioWorkOf(area ? orgOfArea(area, studio) : null), [area, studio]);
  if (!target || !area) return null;

  const milestone = target.projectId ? sorted.find((m) => String(m._id) === String(target.projectId)) || null : null;
  const item = milestone
    ? { key: String(milestone._id), milestone, title: milestone.name, tasks: groups.get(String(milestone._id)) || [], canAdd: true }
    : { key: "outside", milestone: null, title: "Outside a project", tasks: groups.get("") || [], canAdd: true };

  // What ProjectPane draws (see AreaParts).
  const page = {
    area,
    byFunction: false,
    milestones: sorted,
    subtasksByParent,
    studioWork,
    coreFunctions: CORE,
    goalOf: (m) => (m.servesGoal ? goals.find((g) => String(g._id) === String(idOf(m.servesGoal))) || null : null),
    handlers,
    onQuickAdd: (m, title) => onAddTask(area, title, null, m?._id || null),
    onSetStatus: (m, status) => onUpdateMilestone(m, { status }),
    onToggleComplete: (m) => onUpdateMilestone(m, { status: m.status === "completed" ? "active" : "completed" }),
    onEditProject: (m) => setForm(m),
    onManageAll,
    onSuggestTasks,
    likelyOf: (m) => planDates?.get(String(m._id)) || null,
    onOpenPlan: onClose, // "Likely done …": the Timeline is right behind
    onOpenGoal,
    onOpenSteps: (m) => setStepsFor(String(m._id)),
    ideas: [],
    ideaActions: null,
    sections: [],
  };

  // Escape reaches every open window: only the one on top closes.
  const close = () => {
    if (!form && !stepsFor && !busy) onClose();
  };

  return (
    <>
      <ModalShell
        open
        onClose={close}
        size="lg"
        title={
          <span className="inline-flex items-center gap-2 min-w-0 max-w-full">
            <IconArea className={`w-4 h-4 shrink-0 ${areaText(area.headerColor)}`} />
            <span className="truncate">{area.name}</span>
          </span>
        }
        headerRight={
          <button
            type="button"
            onClick={() => onOpenArea(area)}
            className="shrink-0 rounded-lg border border-edge bg-surface-2 px-2.5 py-1 text-xs font-medium text-fg-muted hover:text-fg hover:bg-surface-hover"
          >
            Open area
          </button>
        }
        bodyClassName="p-0"
      >
        <div data-testid="project-window">
          <ProjectPane key={`${item.key}-${target.taskId || ""}`} item={item} page={page} highlight={target.taskId ? String(target.taskId) : null} />
        </div>
      </ModalShell>
      <ProjectFormModal
        open={Boolean(form)}
        milestone={form}
        area={area}
        functions={areaFunctions(area, studio)}
        goals={goals}
        onClose={() => setForm(null)}
        onSave={(data) => onUpdateMilestone(form, data)}
      />
      <ProjectStepsDialog areaId={stepsFor ? String(area._id) : null} projectId={stepsFor} onClose={() => setStepsFor(null)} onChanged={onRefresh} />
    </>
  );
}
