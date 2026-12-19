"use client";

// Business page v2, a section of Operations beside the classic Business
// page (which stays as it is). Everything hangs off an AREA, a Planner
// project (Lexis Hub, UniEuropeia, My tasks…); an area may be a business
// (Business.area links the two). An area has:
//   Projects  its milestones: one-off work with a goal and an end (Lexis
//             Club), each going through plan → schedule → control, or a
//             quick job, a short checklist (ProjectView)
//   Business  for a business, its own standing work by topic: definition,
//             legal & admin, team, money, customers, numbers, running it
// Tasks are the area's Planner tasks (TaskDialog edits one), so the Planner
// and the timer show the same work. Query: ?area= ?project= ?task= ?tab=.

import React, { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import toast from "react-hot-toast";
import Dropdown from "@/components/ui/Dropdown";
import ModalShell from "@/components/planner/ModalShell";
import BusinessForm from "@/components/business/BusinessForm";
import ProjectView, { StepPill } from "@/components/business/ProjectView";
import TaskDialog from "@/components/business/TaskDialog";
import { OutLink } from "@/components/business/LinkField";
import { businessApi } from "@/lib/business/client";
import { planSchedule, projectStepOf, formatHours, expectedHours } from "@/lib/business/engine";
import { TOPICS } from "@/lib/business/topics";
import { localDay, shortDate } from "@/lib/business/dates";
import { Segmented } from "@/components/notebook/notebookUi";
import { HelpTip } from "@/components/business/IdeaTasks";
import { ActionButton, Panel, ProgressBar, Spinner, IconAlert, IconEdit, IconPlus, inputClass } from "@/components/business/businessUi";

const TABS = [
  { value: "projects", label: "Projects" },
  { value: "business", label: "Business" },
];
const KINDS = [
  { value: "project", label: "Project" },
  { value: "quick", label: "Quick job" },
];

// Business-tab order: what the business is first, then the rest as TOPICS lists them.
const TOPIC_ORDER = [...TOPICS.filter((t) => t.key === "definition"), ...TOPICS.filter((t) => t.key !== "definition")];

const pct = (chance) => (chance > 0.995 ? ">99%" : chance < 0.005 ? "<1%" : `${Math.round(chance * 100)}%`);
const chanceTone = (chance) => (chance >= 0.9 ? "text-success" : chance >= 0.5 ? "text-warning" : "text-danger");

/** One project on the Projects tab. */
function ProjectCard({ project, tasks, schedule, onOpen }) {
  const done = tasks.filter((t) => t.status === "completed").length;
  const left = tasks.filter((t) => t.status !== "completed").reduce((sum, t) => sum + (expectedHours(t.estimate) || 0), 0);
  const step = projectStepOf(tasks, project.kind);
  return (
    <button type="button" onClick={onOpen} className="w-full text-left p-3 rounded-xl border border-edge bg-surface hover:border-edge-strong transition-colors space-y-2">
      <div className="flex items-center gap-2">
        <span className="min-w-0 flex-1 truncate text-sm font-semibold text-fg">{project.name}</span>
        <StepPill step={step} kind={project.kind} />
      </div>
      <ProgressBar percent={tasks.length ? (done / tasks.length) * 100 : 0} label={`${project.name} progress`} />
      <div className="flex flex-wrap items-center gap-x-1 gap-y-1 text-xs text-fg-muted tabular-nums">
        <span>
          {done}/{tasks.length} done
        </span>
        {left ? <span>· ~{formatHours(left)} left</span> : null}
        {schedule?.finishDay && step !== "done" ? (
          <span>
            · done {shortDate(schedule.finishDay)}
            {schedule.finish90Day !== schedule.finishDay ? ` · 90% ${shortDate(schedule.finish90Day)}` : ""}
          </span>
        ) : null}
        {project.endDate && schedule?.chance != null && step !== "done" ? (
          <span className={chanceTone(schedule.chance)}>
            · {pct(schedule.chance)} by {shortDate(project.endDate)}
          </span>
        ) : null}
      </div>
    </button>
  );
}

/** A task as a checklist line: done box, title (opens it), hours. */
function TaskLine({ task, onToggle, onOpen }) {
  const done = task.status === "completed";
  const hours = expectedHours(task.estimate);
  return (
    <li className="flex items-center gap-2 px-1 py-0.5 rounded-md hover:bg-surface-hover">
      <input type="checkbox" checked={done} onChange={() => onToggle(task)} className="accent-primary shrink-0" aria-label={`${task.title} done`} />
      <button type="button" onClick={() => onOpen(task)} className={`min-w-0 flex-1 truncate text-left text-sm ${done ? "text-fg-subtle line-through" : "text-fg"}`}>
        {task.title}
      </button>
      {task.status === "in_progress" ? <span className="shrink-0 text-[11px] font-semibold text-primary">Doing</span> : null}
      {hours ? <span className="shrink-0 text-xs text-fg-subtle tabular-nums">~{formatHours(hours)}</span> : null}
    </li>
  );
}

/** A quick job: its tasks as a checklist, right on the list. */
function QuickCard({ project, tasks, onToggle, onOpenTask, onOpen }) {
  const done = tasks.filter((t) => t.status === "completed").length;
  return (
    <div className="p-3 rounded-xl border border-edge bg-surface space-y-1.5">
      <div className="flex items-center gap-2">
        <button type="button" onClick={onOpen} className="min-w-0 flex-1 truncate text-left text-sm font-semibold text-fg hover:underline underline-offset-2">
          {project.name}
        </button>
        <span className="text-xs text-fg-muted tabular-nums">
          {done}/{tasks.length}
        </span>
      </div>
      {tasks.length ? (
        <ul className="space-y-0.5">
          {tasks.map((task) => (
            <TaskLine key={task.id} task={task} onToggle={onToggle} onOpen={onOpenTask} />
          ))}
        </ul>
      ) : (
        <p className="text-xs text-fg-subtle">No tasks yet.</p>
      )}
    </div>
  );
}

function NewProject({ onCreate }) {
  const [open, setOpen] = useState(false);
  const [name, setName] = useState("");
  const [kind, setKind] = useState("project");
  const [busy, setBusy] = useState(false);
  if (!open) {
    return (
      <ActionButton tone="primary" Icon={IconPlus} onClick={() => setOpen(true)}>
        New project
      </ActionButton>
    );
  }
  const submit = async (e) => {
    e.preventDefault();
    if (!name.trim()) return;
    setBusy(true);
    const ok = await onCreate({ name: name.trim(), kind });
    setBusy(false);
    if (ok) {
      setName("");
      setOpen(false);
    }
  };
  return (
    <form onSubmit={submit} className="flex flex-wrap items-center gap-2 w-full">
      <input className={`${inputClass} flex-1 min-w-[12rem]`} value={name} onChange={(e) => setName(e.target.value)} placeholder="Project name" maxLength={120} autoFocus />
      <Segmented value={kind} options={KINDS} onChange={setKind} label="Size" />
      <ActionButton type="submit" tone="primary" busy={busy}>
        Create
      </ActionButton>
      <ActionButton tone="ghost" onClick={() => setOpen(false)} disabled={busy}>
        Cancel
      </ActionButton>
    </form>
  );
}

/** The business's own standing work in one topic, with a quick add. */
function TopicBlock({ topic, tasks, onAdd, onToggle, onOpen, children }) {
  const [adding, setAdding] = useState(false);
  const [title, setTitle] = useState("");
  const open = tasks.filter((t) => t.status !== "completed").length;
  const submit = async (e) => {
    e.preventDefault();
    if (!title.trim()) return;
    const ok = await onAdd(topic, title.trim());
    if (ok) setTitle("");
  };
  return (
    <Panel className="p-3 space-y-2">
      <div className="flex items-center gap-2">
        <h3 className="flex-1 text-sm font-semibold text-fg">{topic.label}</h3>
        <span className="text-xs text-fg-muted tabular-nums">{tasks.length ? `${open} open · ${tasks.length}` : ""}</span>
        <button type="button" onClick={() => setAdding((v) => !v)} className="p-1 rounded-md text-fg-subtle hover:text-fg hover:bg-surface-hover" aria-label={`Add to ${topic.label}`}>
          <IconPlus className="w-4 h-4" />
        </button>
      </div>
      {children}
      {tasks.length ? (
        <ul className="space-y-0.5">
          {tasks.map((task) => (
            <TaskLine key={task.id} task={task} onToggle={onToggle} onOpen={onOpen} />
          ))}
        </ul>
      ) : children ? null : (
        <p className="text-xs text-fg-subtle">Nothing here yet.</p>
      )}
      {adding ? (
        <form onSubmit={submit} className="flex gap-2">
          <input className={`${inputClass} flex-1`} value={title} onChange={(e) => setTitle(e.target.value)} placeholder={`Add to ${topic.label}`} maxLength={160} autoFocus />
          <ActionButton type="submit" size="sm" tone="primary">
            Add
          </ActionButton>
        </form>
      ) : null}
    </Panel>
  );
}

/** What the business is: its description, where the work happens and its "done by" date. */
function BusinessIdentity({ business, onEdit }) {
  const facts = [business.link ? <OutLink key="link" link={business.link} className="inline-flex items-center gap-1 min-w-0 text-primary hover:underline underline-offset-2" /> : null, business.target ? <span key="t">Done by {shortDate(business.target)}</span> : null].filter(Boolean);
  if (!business.description && !facts.length) {
    return (
      <button type="button" onClick={onEdit} className="text-xs text-primary hover:underline underline-offset-2">
        Say what {business.name} is
      </button>
    );
  }
  return (
    <div className="space-y-1">
      {business.description ? <p className="text-sm text-fg-muted whitespace-pre-line">{business.description}</p> : null}
      {facts.length ? <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-fg-muted">{facts}</div> : null}
    </div>
  );
}

/** A business not linked to an area yet: pick its Planner project, or create one. */
function LinkBusiness({ business, areas, onLink, onCreate }) {
  const free = areas.filter((a) => !a.business);
  const same = free.find((a) => a.name.trim().toLowerCase() === business.name.trim().toLowerCase());
  const [areaId, setAreaId] = useState(same?.id || free[0]?.id || "");
  return (
    <Panel className="p-3 flex flex-wrap items-center gap-2">
      <p className="flex-1 min-w-[12rem] text-sm text-fg">
        Link <span className="font-semibold">{business.name}</span> to its Planner project
      </p>
      {free.length ? (
        <>
          <Dropdown value={areaId} options={free.map((a) => ({ value: a.id, label: a.name }))} onChange={setAreaId} compact />
          <ActionButton size="sm" tone="primary" disabled={!areaId} onClick={() => onLink(business, areaId)}>
            Link
          </ActionButton>
        </>
      ) : null}
      <ActionButton size="sm" tone={free.length ? "ghost" : "primary"} onClick={() => onCreate(business)}>
        Create area {business.name}
      </ActionButton>
    </Panel>
  );
}

export default function BusinessV2App() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const areaParam = searchParams.get("area");
  const projectId = searchParams.get("project");
  const taskId = searchParams.get("task");
  const tab = searchParams.get("tab") === "business" ? "business" : "projects";
  const [moving, setMoving] = useState(false);
  const [areas, setAreas] = useState(null);
  const [data, setData] = useState(null);
  const [schedule, setSchedule] = useState(null);
  const [error, setError] = useState(null);
  const [editing, setEditing] = useState(false);
  const today = localDay();

  const setParams = useCallback(
    (patch) => {
      const next = new URLSearchParams(searchParams.toString());
      next.set("section", "business2");
      for (const [key, value] of Object.entries(patch)) {
        if (value == null || value === "") next.delete(key);
        else next.set(key, value);
      }
      router.replace(`/operations?${next.toString()}`, { scroll: false });
    },
    [router, searchParams],
  );

  const areaId = useMemo(() => {
    if (!areas) return null;
    if (areaParam && areas.areas.some((a) => a.id === areaParam)) return areaParam;
    return (areas.areas.find((a) => a.business) || areas.areas[0])?.id || null;
  }, [areas, areaParam]);

  const loadAreas = useCallback(async () => {
    try {
      setAreas(await businessApi("/api/business/areas"));
    } catch (e) {
      setError(e.message || "Could not load your areas.");
    }
  }, []);

  const load = useCallback(async () => {
    if (!areaId) return;
    setError(null);
    try {
      const [projects, plan] = await Promise.all([businessApi(`/api/business/projects?area=${areaId}`), businessApi("/api/business/schedule")]);
      setData(projects);
      setSchedule(plan);
    } catch (e) {
      setError(e.message || "Could not load the area.");
    }
  }, [areaId]);

  useEffect(() => {
    loadAreas();
  }, [loadAreas]);
  useEffect(() => {
    load();
  }, [load]);

  // The whole plan (every area, so one person's time is shared), read per project.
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

  const linkBusiness = async (business, area) => {
    try {
      await businessApi("/api/business", { method: "PATCH", body: { id: business.id, area } });
      await loadAreas();
      setParams({ area, project: null, task: null });
    } catch (e) {
      toast.error(e.message || "Could not link it.");
    }
  };
  const createArea = async (business) => {
    try {
      const res = await businessApi("/api/business/areas", { method: "POST", body: { name: business.name, businessId: business.id } });
      await loadAreas();
      setParams({ area: res.area.id, project: null, task: null });
    } catch (e) {
      toast.error(e.message || "Could not create the area.");
    }
  };
  const moveLegacy = async () => {
    // One move at a time: two at once could copy the items twice.
    if (moving) return;
    setMoving(true);
    try {
      const res = await businessApi("/api/business/move", { method: "POST", body: { businessId: data.business.id } });
      toast.success(`Moved ${res.moved} work item${res.moved === 1 ? "" : "s"} to the Planner.`);
      await load();
    } catch (e) {
      toast.error(e.message || "Could not move them.");
    } finally {
      setMoving(false);
    }
  };

  if (error) {
    return (
      <Panel className="p-5 mx-3 md:mx-0 flex items-center gap-3">
        <IconAlert className="w-5 h-5 text-danger shrink-0" />
        <p className="flex-1 text-sm text-fg">{error}</p>
        <ActionButton
          size="sm"
          onClick={() => {
            loadAreas();
            load();
          }}
        >
          Try again
        </ActionButton>
      </Panel>
    );
  }
  if (!areas || (areaId && (!data || data.area.id !== areaId))) {
    return (
      <div className="flex items-center justify-center gap-2 py-16 text-sm text-fg-muted">
        <Spinner className="w-4 h-4" /> Loading…
      </div>
    );
  }
  if (!areaId) {
    return (
      <Panel className="p-5 mx-3 md:mx-0 space-y-3">
        <p className="text-sm text-fg-muted">
          No areas yet. An area is a project in the <Link href="/planner" className="text-primary font-semibold">Planner</Link> (a business, your studies, your own tasks).
        </p>
        {areas.unlinked.map((b) => (
          <LinkBusiness key={b.id} business={b} areas={[]} onLink={linkBusiness} onCreate={createArea} />
        ))}
      </Panel>
    );
  }

  const { area, business } = data;
  const tasksOf = (id) => data.tasks.filter((t) => t.project === id);
  const openTask = taskId ? data.tasks.find((t) => t.id === taskId) || null : null;
  const openTaskDialog = (task) => setParams({ task: task.id });
  const toggle = (task) => mutate("/api/business/tasks", "PATCH", { id: task.id, status: task.status === "completed" ? "not_started" : "completed" }, "Could not save the task.");
  const dialog = (
    <TaskDialog task={openTask} tasks={data.tasks} projects={data.projects} onClose={() => setParams({ task: null })} mutate={mutate} />
  );
  const legacyBanner =
    data.legacy > 0 && business ? (
      <Panel className="p-3 flex flex-wrap items-center gap-2">
        <p className="flex-1 min-w-[14rem] text-sm text-fg">
          <span className="font-semibold tabular-nums">{data.legacy}</span> work item{data.legacy === 1 ? " is" : "s are"} still on the classic Business page.
        </p>
        <ActionButton size="sm" tone="primary" onClick={moveLegacy} busy={moving}>
          Move them to the Planner
        </ActionButton>
        <HelpTip>
          Each work item becomes a Planner task of {area.name}, keeping its time, rush, link, status and what it waits on; ideas planned
          before become projects. The classic page keeps showing the old items, so nothing is lost.
        </HelpTip>
      </Panel>
    ) : null;

  const openProject = projectId ? data.projects.find((p) => p.id === projectId) : null;
  if (openProject) {
    return (
      <>
        <ProjectView
          area={area}
          business={business}
          project={openProject}
          tasks={tasksOf(openProject.id)}
          plan={plan}
          planInput={planInput}
          onBack={() => setParams({ project: null })}
          onOpenTask={openTaskDialog}
          mutate={mutate}
          reload={load}
        />
        {dialog}
      </>
    );
  }

  const projects = data.projects.filter((p) => p.kind !== "quick");
  const quick = data.projects.filter((p) => p.kind === "quick");
  const stepOf = (p) => projectStepOf(tasksOf(p.id), p.kind);
  const live = projects.filter((p) => stepOf(p) !== "done");
  const quickOpen = quick.filter((p) => stepOf(p) !== "done");
  const finished = data.projects.filter((p) => stepOf(p) === "done");
  const scheduleOf = (id) => plan?.projects.find((p) => p.id === id) || null;
  const standing = data.tasks.filter((t) => !t.project);
  const other = standing.filter((t) => !t.topic);
  const otherOpen = other.filter((t) => t.status !== "completed");
  const areaOptions = areas.areas.map((a) => ({ value: a.id, label: a.business && a.business.name !== a.name ? `${a.name} · ${a.business.name}` : a.name }));

  return (
    <div className="px-3 md:px-0 space-y-3" data-testid="business-v2">
      <Panel className="p-3 flex flex-wrap items-center gap-2">
        {areaOptions.length > 1 ? (
          <Dropdown value={area.id} options={areaOptions} onChange={(value) => setParams({ area: value, project: null, task: null })} compact />
        ) : (
          <span className="text-base font-semibold text-fg">{area.name}</span>
        )}
        {business ? (
          <button type="button" onClick={() => setEditing(true)} className="p-1.5 rounded-md text-fg-subtle hover:text-fg hover:bg-surface-hover" aria-label="Edit business">
            <IconEdit className="w-4 h-4" />
          </button>
        ) : null}
        <Segmented value={tab} options={TABS} onChange={(value) => setParams({ tab: value === "projects" ? null : value })} size="md" label="View" />
        <span className="flex-1" />
        <span className="text-xs text-fg-muted tabular-nums whitespace-nowrap">
          {live.length} project{live.length === 1 ? "" : "s"} · {quickOpen.length} quick
        </span>
        <HelpTip>
          An area is a project in the Planner: a business, your studies, your own tasks. Its projects (the Planner&apos;s milestones) go
          through the three steps of project management: plan (goal and tasks), schedule (order, dates, critical path) and control (progress
          against the plan, with the hours from the timer). A quick job is a short checklist with no schedule. When the area is a business,
          the Business tab holds its own standing work: definition, legal, team, money…
        </HelpTip>
      </Panel>

      {areas.unlinked.map((b) => (
        <LinkBusiness key={b.id} business={b} areas={areas.areas} onLink={linkBusiness} onCreate={createArea} />
      ))}
      {legacyBanner}

      {tab === "projects" ? (
        <>
          <div className="flex items-center gap-2">
            <NewProject onCreate={(fields) => mutate("/api/business/projects", "POST", { areaId: area.id, ...fields }, "Could not create the project.")} />
          </div>

          {live.length ? (
            <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-2">
              {live.map((p) => (
                <ProjectCard key={p.id} project={p} tasks={tasksOf(p.id)} schedule={scheduleOf(p.id)} onOpen={() => setParams({ project: p.id })} />
              ))}
            </div>
          ) : (
            <p className="text-sm text-fg-muted">No projects under way. Plan an idea from the Inbox, or start one here.</p>
          )}

          {quickOpen.length ? (
            <section className="space-y-2">
              <h2 className="text-sm font-semibold text-fg">Quick jobs</h2>
              <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-2">
                {quickOpen.map((p) => (
                  <QuickCard key={p.id} project={p} tasks={tasksOf(p.id)} onToggle={toggle} onOpenTask={openTaskDialog} onOpen={() => setParams({ project: p.id })} />
                ))}
              </div>
            </section>
          ) : null}

          {finished.length ? (
            <details>
              <summary className="cursor-pointer text-sm text-fg-muted hover:text-fg">Done · {finished.length}</summary>
              <ul className="mt-2 space-y-1">
                {finished.map((p) => (
                  <li key={p.id}>
                    <button type="button" onClick={() => setParams({ project: p.id })} className="text-sm text-fg-muted hover:text-fg">
                      {p.name}
                    </button>
                  </li>
                ))}
              </ul>
            </details>
          ) : null}
        </>
      ) : business ? (
        <>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
            {TOPIC_ORDER.map((topic) => (
              <TopicBlock
                key={topic.key}
                topic={topic}
                tasks={standing.filter((t) => t.topic === topic.key)}
                onToggle={toggle}
                onOpen={openTaskDialog}
                onAdd={(t, title) => mutate("/api/business/tasks", "POST", { areaId: area.id, title, topic: t.key }, "Could not add it.")}
              >
                {topic.key === "definition" ? <BusinessIdentity business={business} onEdit={() => setEditing(true)} /> : null}
              </TopicBlock>
            ))}
          </div>
          {other.length ? (
            <details>
              <summary className="cursor-pointer text-sm text-fg-muted hover:text-fg">
                Other tasks · {otherOpen.length} open
                <span className="text-fg-subtle"> (everyday tasks in the </span>
                <Link href="/planner" className="text-primary hover:underline underline-offset-2">
                  Planner
                </Link>
                <span className="text-fg-subtle">)</span>
              </summary>
              <ul className="mt-2 space-y-0.5">
                {other.map((task) => (
                  <TaskLine key={task.id} task={task} onToggle={toggle} onOpen={openTaskDialog} />
                ))}
              </ul>
            </details>
          ) : null}
        </>
      ) : (
        <Panel className="p-4 space-y-2">
          <p className="text-sm text-fg-muted">
            {area.name} is not a business, so it has no business profile (definition, legal, team, money). Its projects and tasks work all
            the same.
          </p>
          {areas.unlinked.length ? (
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-sm text-fg">Link a business to it:</span>
              {areas.unlinked.map((b) => (
                <ActionButton key={b.id} size="sm" onClick={() => linkBusiness(b, area.id)}>
                  {b.name}
                </ActionButton>
              ))}
            </div>
          ) : null}
        </Panel>
      )}

      {dialog}

      <ModalShell open={editing && Boolean(business)} onClose={() => setEditing(false)} title="Edit business" bodyClassName="px-5 py-4">
        {editing && business ? (
          <BusinessForm
            key={`edit-${business.id}`}
            initial={business}
            submitLabel="Save"
            onSubmit={async (fields) => {
              const ok = await mutate("/api/business", "PATCH", { id: business.id, ...fields }, "Could not save the business.");
              if (ok) {
                setEditing(false);
                loadAreas();
              }
            }}
            onCancel={() => setEditing(false)}
          />
        ) : null}
      </ModalShell>
    </div>
  );
}
