"use client";

// The ideas inbox, a section of Operations. New ideas are written down here
// (or on the Capture page) instead of being started on the spot, and decided
// once a week in the Weekly plan: planned into a business as work items,
// put off, or dropped. The header shows the work-in-progress limits the
// server holds to (LIMITS.wipItems work items, LIMITS.wipIdeas ideas).
//
// Where an idea stands (inbox, later, active, done, dropped) is derived by
// ideaStateOf in src/lib/business/engine.js; only inbox / planned / dropped
// and the revisit date are stored.

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import toast from "react-hot-toast";
import ModalShell from "@/components/planner/ModalShell";
import Dropdown from "@/components/ui/Dropdown";
import { businessApi } from "@/lib/business/client";
import { ideaStateOf, totalHours, formatHours } from "@/lib/business/engine";
import { LIMITS } from "@/lib/business/phases";
import { ActionButton, Panel, Spinner, IconPlus, IconTrash, IconAlert } from "@/components/business/businessUi";
import IdeaTasks, { HelpTip, savedTasks } from "@/components/business/IdeaTasks";

const VIEWS = [
  { key: "inbox", label: "Inbox" },
  { key: "later", label: "Later" },
  { key: "active", label: "Active" },
  { key: "done", label: "Done" },
  { key: "dropped", label: "Dropped" },
];

/** Today as "YYYY-MM-DD" in the user's own time zone. */
function localDay(offsetDays = 0) {
  const d = new Date();
  d.setDate(d.getDate() + offsetDays);
  const pad = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

const shortDate = (day) =>
  day ? new Date(`${day}T12:00:00`).toLocaleDateString(undefined, { day: "numeric", month: "short" }) : "";

const EMPTY = { ideas: [], items: [], inProgress: [], businesses: [], limits: { wipItems: LIMITS.wipItems, wipIdeas: LIMITS.wipIdeas } };

/* ── small parts ───────────────────────────────────────── */

function LimitChip({ label, used, limit }) {
  const full = used >= limit;
  return (
    <span
      className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full border text-xs font-semibold tabular-nums whitespace-nowrap ${
        full ? "border-warning/40 bg-warning/10 text-warning" : "border-edge bg-surface-2 text-fg-muted"
      }`}
    >
      {label}
      <span className={full ? "" : "text-fg"}>
        {used}/{limit}
      </span>
    </span>
  );
}

function IdeaRow({ idea, state, items, businessName, onOpen }) {
  const planned = state === "active" || state === "done";
  const hours = totalHours(planned ? items : idea.tasks);
  const done = items.filter((item) => item.status === "completed").length;
  const left = planned ? totalHours(items.filter((item) => item.status !== "completed")) : null;
  return (
    <li>
      <button
        type="button"
        onClick={() => onOpen(idea)}
        className="w-full text-left flex items-center gap-3 px-4 py-3 hover:bg-surface-hover transition-colors"
      >
        <span className="flex-1 min-w-0">
          <span className={`block text-sm font-medium truncate ${state === "dropped" ? "text-fg-subtle line-through" : "text-fg"}`}>
            {idea.title}
          </span>
          <span className="flex flex-wrap items-center gap-x-2 text-xs text-fg-muted">
            {planned ? (
              <span className="tabular-nums">
                {done}/{items.length} done{state === "active" && left.expected ? ` · ~${formatHours(left.expected)} left` : ""}
              </span>
            ) : idea.tasks.length ? (
              <span className="tabular-nums">
                {idea.tasks.length} task{idea.tasks.length === 1 ? "" : "s"}
                {hours.expected ? ` · ~${formatHours(hours.expected)}` : ""}
              </span>
            ) : (
              <span>No tasks yet</span>
            )}
            {businessName ? <span className="truncate">{businessName}</span> : null}
            {state === "later" ? <span>Back {shortDate(idea.revisitOn)}</span> : null}
          </span>
        </span>
        {planned && items.length ? (
          <span className="w-16 h-1.5 shrink-0 rounded-full bg-surface-2 overflow-hidden" aria-hidden="true">
            <span className="block h-full bg-success rounded-full" style={{ width: `${Math.round((done / items.length) * 100)}%` }} />
          </span>
        ) : null}
      </button>
    </li>
  );
}

/* ── one idea: edit, then decide ───────────────────────── */

/**
 * The idea's title, notes, business and tasks as a draft, with the decision
 * buttons underneath. Every action hands the draft over, so the parent can
 * save it and act in one go.
 */
function IdeaEditor({ idea, state, items, businesses, ideasFull, busy, onAction, onDraft }) {
  const [draft, setDraft] = useState(() => ({
    title: idea.title,
    notes: idea.notes,
    business: idea.business || (businesses.length === 1 ? businesses[0].id : null),
    tasks: idea.tasks,
  }));
  const planned = state === "active" || state === "done";

  // The parent keeps the latest draft, to save it when the dialog closes.
  useEffect(() => {
    onDraft?.(draft);
  }, [draft, onDraft]);

  const set = (patch) => setDraft((prev) => ({ ...prev, ...patch }));
  const act = (action, extra = {}) => onAction(action, { ...draft, tasks: savedTasks(draft.tasks) }, extra);

  if (planned) {
    const business = businesses.find((b) => b.id === idea.business);
    return (
      <div className="space-y-3">
        {idea.notes ? <p className="text-sm text-fg-muted whitespace-pre-wrap">{idea.notes}</p> : null}
        <ul className="divide-y divide-edge border border-edge rounded-xl overflow-hidden">
          {items.map((item) => (
            <li key={item.id} className="flex items-center gap-2 px-3 py-2 text-sm">
              <span
                className={`w-2 h-2 rounded-full shrink-0 ${
                  item.status === "completed" ? "bg-success" : item.status === "in_progress" ? "bg-primary" : "bg-edge"
                }`}
                aria-hidden="true"
              />
              <span className={`flex-1 min-w-0 truncate ${item.status === "completed" ? "text-fg-subtle line-through" : "text-fg"}`}>
                {item.title}
              </span>
              <span className="text-xs text-fg-muted tabular-nums">{item.estimate ? `~${formatHours(totalHours([item]).expected)}` : ""}</span>
            </li>
          ))}
        </ul>
        {business ? (
          <Link
            href={`/operations?section=business&b=${business.id}`}
            className="inline-flex text-sm font-semibold text-primary hover:underline"
          >
            Open in {business.name}
          </Link>
        ) : null}
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <input
        value={draft.title}
        onChange={(e) => set({ title: e.target.value.slice(0, LIMITS.title) })}
        className="w-full bg-transparent text-lg font-semibold text-fg outline-none placeholder:text-fg-subtle"
        placeholder="The idea in a few words"
        aria-label="Idea"
      />
      <textarea
        value={draft.notes}
        onChange={(e) => set({ notes: e.target.value.slice(0, LIMITS.notes) })}
        rows={2}
        placeholder="Notes: why, for whom, what done looks like"
        className="w-full px-3 py-2 rounded-lg bg-surface-2 border border-edge text-sm text-fg outline-none placeholder:text-fg-subtle focus:border-focus resize-y"
        aria-label="Notes"
      />
      <Dropdown
        value={draft.business}
        onChange={(value) => set({ business: value })}
        options={businesses.map((b) => ({ value: b.id, label: b.name }))}
        placeholder="Which business is it for?"
        label="For"
        emptyText="No business yet"
      />
      <IdeaTasks idea={draft} tasks={draft.tasks} onChange={(tasks) => set({ tasks })} businessId={draft.business} />

      <div className="flex flex-wrap items-center gap-2 pt-3 border-t border-edge">
        {state === "dropped" ? (
          <ActionButton size="sm" busy={busy === "restore"} onClick={() => act("restore")}>
            Back to inbox
          </ActionButton>
        ) : (
          <>
            <ActionButton size="sm" tone="ghost" busy={busy === "drop"} onClick={() => act("drop")}>
              Drop
            </ActionButton>
            <ActionButton size="sm" busy={busy === "later"} onClick={() => act("later", { days: 7 })}>
              Next week
            </ActionButton>
            <ActionButton size="sm" tone="ghost" busy={busy === "later30"} onClick={() => act("later", { days: 30, key: "later30" })}>
              In a month
            </ActionButton>
          </>
        )}
        <span className="flex-1" />
        {ideasFull ? (
          <span className="text-xs text-warning" title="Finish or drop an active idea first">
            {LIMITS.wipIdeas} ideas already active
          </span>
        ) : null}
        <ActionButton
          size="sm"
          tone="primary"
          busy={busy === "plan"}
          disabled={ideasFull || !draft.title.trim()}
          onClick={() => act("plan")}
        >
          Plan it
        </ActionButton>
      </div>
    </div>
  );
}

/* ── the section ───────────────────────────────────────── */

export default function InboxApp() {
  const [data, setData] = useState(EMPTY);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(null);
  const [view, setView] = useState("inbox");
  const [newTitle, setNewTitle] = useState("");
  const [adding, setAdding] = useState(false);
  const [openId, setOpenId] = useState(null);
  const [busy, setBusy] = useState(null);
  const [weekly, setWeekly] = useState(null); // { queue: [ids], index }
  const draftRef = useRef(null);
  const today = localDay();

  const load = useCallback(async () => {
    setLoadError(null);
    try {
      const res = await businessApi("/api/business/ideas");
      setData(res);
    } catch (e) {
      setLoadError(e.message || "Could not load the inbox.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  /* ── derived ─────────────────────────────────────────── */

  const itemsByIdea = useMemo(() => {
    const map = new Map();
    for (const item of data.items) {
      if (!map.has(item.idea)) map.set(item.idea, []);
      map.get(item.idea).push(item);
    }
    return map;
  }, [data.items]);
  const stateOf = useCallback((idea) => ideaStateOf(idea, itemsByIdea.get(idea.id) || [], today), [itemsByIdea, today]);
  const groups = useMemo(() => {
    const out = Object.fromEntries(VIEWS.map((v) => [v.key, []]));
    for (const idea of data.ideas) out[stateOf(idea)].push(idea);
    return out;
  }, [data.ideas, stateOf]);
  const businessName = useMemo(() => new Map(data.businesses.map((b) => [b.id, b.name])), [data.businesses]);
  const activeCount = groups.active.length;
  const ideasFull = activeCount >= data.limits.wipIdeas;
  const openIdea = openId ? data.ideas.find((idea) => idea.id === openId) || null : null;

  /* ── changes ─────────────────────────────────────────── */

  const replaceIdea = (idea) => setData((prev) => ({ ...prev, ideas: prev.ideas.map((other) => (other.id === idea.id ? idea : other)) }));

  const addIdea = async (e) => {
    e?.preventDefault();
    const title = newTitle.trim();
    if (!title) return;
    setAdding(true);
    try {
      const res = await businessApi("/api/business/ideas", { method: "POST", body: { title } });
      setData((prev) => ({ ...prev, ideas: [res.idea, ...prev.ideas] }));
      setNewTitle("");
      setView("inbox");
    } catch (err) {
      toast.error(err.message || "Could not add the idea.");
    } finally {
      setAdding(false);
    }
  };

  const isDirty = (idea, draft) =>
    !!draft &&
    (draft.title.trim() !== idea.title ||
      draft.notes !== idea.notes ||
      (draft.business || null) !== (idea.business || null) ||
      JSON.stringify(savedTasks(draft.tasks)) !== JSON.stringify(idea.tasks));

  /** Saves the draft when it differs from what is stored. Returns the idea as stored, or null on failure. */
  const saveDraft = async (idea, draft) => {
    if (!isDirty(idea, draft) || !draft.title.trim()) return idea;
    try {
      const res = await businessApi("/api/business/ideas", {
        method: "PATCH",
        body: { id: idea.id, title: draft.title.trim(), notes: draft.notes, business: draft.business || null, tasks: savedTasks(draft.tasks) },
      });
      replaceIdea(res.idea);
      return res.idea;
    } catch (err) {
      toast.error(err.message || "Could not save the idea.");
      return null;
    }
  };

  /** One decision on an idea. Returns true when it went through. */
  const decide = async (idea, action, draft, extra = {}) => {
    setBusy(extra.key || action);
    try {
      const saved = await saveDraft(idea, draft);
      if (!saved) return false;
      if (action === "plan") {
        const businessId = draft.business || (data.businesses.length === 1 ? data.businesses[0].id : null);
        if (!businessId) {
          toast.error(data.businesses.length ? "Choose the business it is for." : "Create a business first (Operations → Business).");
          return false;
        }
        const res = await businessApi("/api/business/ideas/plan", { method: "POST", body: { id: idea.id, businessId } });
        setData((prev) => ({
          ...prev,
          ideas: prev.ideas.map((other) => (other.id === res.idea.id ? res.idea : other)),
          items: [
            ...prev.items,
            ...res.items.map((item) => ({ id: item.id, idea: item.idea, title: item.title, status: item.status, estimate: item.estimate, business: res.idea.business, phase: item.phase })),
          ],
        }));
        toast.success(`Planned as ${res.items.length} work item${res.items.length === 1 ? "" : "s"}.`, { id: "idea-decide" });
      } else if (action === "later") {
        const revisitOn = localDay(extra.days || 7);
        const res = await businessApi("/api/business/ideas", { method: "PATCH", body: { id: idea.id, revisitOn, status: "inbox" } });
        replaceIdea(res.idea);
        toast(`Back in the inbox on ${shortDate(revisitOn)}.`, { id: "idea-decide" });
      } else if (action === "drop") {
        const res = await businessApi("/api/business/ideas", { method: "PATCH", body: { id: idea.id, status: "dropped" } });
        replaceIdea(res.idea);
        toast("Dropped.", { id: "idea-decide" });
      } else if (action === "restore") {
        const res = await businessApi("/api/business/ideas", { method: "PATCH", body: { id: idea.id, status: "inbox", revisitOn: null } });
        replaceIdea(res.idea);
      }
      return true;
    } catch (err) {
      toast.error(err.message || "That did not work.");
      // Another device may have planned something meanwhile.
      if (err.code === "wip_ideas") load();
      return false;
    } finally {
      setBusy(null);
    }
  };

  const deleteIdea = async (idea) => {
    if (!window.confirm(`Delete "${idea.title}" for good?`)) return;
    try {
      await businessApi("/api/business/ideas", { method: "DELETE", body: { id: idea.id } });
      setData((prev) => ({ ...prev, ideas: prev.ideas.filter((other) => other.id !== idea.id) }));
      setOpenId(null);
    } catch (err) {
      toast.error(err.message || "Could not delete the idea.");
    }
  };

  const closeIdea = async () => {
    const idea = openIdea;
    const draft = draftRef.current;
    setOpenId(null);
    draftRef.current = null;
    if (idea) await saveDraft(idea, draft);
  };

  /* ── weekly plan ─────────────────────────────────────── */

  const startWeekly = () => {
    if (!groups.inbox.length) {
      toast("The inbox is empty. Nothing to decide this week.", { id: "weekly" });
      return;
    }
    // Oldest first: what has waited longest gets decided first.
    setWeekly({ queue: [...groups.inbox].reverse().map((idea) => idea.id), index: 0 });
  };
  const weeklyIdea = weekly ? data.ideas.find((idea) => idea.id === weekly.queue[weekly.index]) || null : null;
  const nextWeekly = () => setWeekly((prev) => (prev ? { ...prev, index: prev.index + 1 } : prev));
  const closeWeekly = async () => {
    const idea = weeklyIdea;
    const draft = draftRef.current;
    setWeekly(null);
    draftRef.current = null;
    if (idea) await saveDraft(idea, draft);
  };

  const onDraft = useCallback((draft) => {
    draftRef.current = draft;
  }, []);

  /* ── render ──────────────────────────────────────────── */

  if (loading) {
    return (
      <div className="flex items-center justify-center gap-2 py-16 text-sm text-fg-muted">
        <Spinner className="w-4 h-4" /> Loading the inbox…
      </div>
    );
  }
  if (loadError) {
    return (
      <Panel className="p-5 mx-3 md:mx-0 flex items-center gap-3">
        <IconAlert className="w-5 h-5 text-danger shrink-0" />
        <p className="flex-1 text-sm text-fg">{loadError}</p>
        <ActionButton size="sm" onClick={load}>
          Try again
        </ActionButton>
      </Panel>
    );
  }

  const list = groups[view];
  const inProgressNames = data.inProgress.map((item) => item.title);

  return (
    <div className="px-3 md:px-0 space-y-3" data-testid="inbox-app">
      <Panel className="p-3 flex flex-wrap items-center gap-2">
        <form onSubmit={addIdea} className="flex-1 min-w-[220px] flex items-center gap-2">
          <input
            value={newTitle}
            onChange={(e) => setNewTitle(e.target.value.slice(0, LIMITS.title))}
            placeholder="New idea? Write it down and keep going"
            className="flex-1 min-w-0 px-3 py-2 rounded-lg bg-surface-2 border border-edge text-sm text-fg outline-none placeholder:text-fg-subtle focus:border-focus"
            aria-label="New idea"
          />
          <ActionButton type="submit" tone="primary" Icon={IconPlus} busy={adding} disabled={!newTitle.trim()}>
            Add
          </ActionButton>
        </form>
        <div className="flex items-center gap-1.5 w-full sm:w-auto">
          <LimitChip label="Doing" used={data.inProgress.length} limit={data.limits.wipItems} />
          <LimitChip label="Ideas" used={activeCount} limit={data.limits.wipIdeas} />
          <HelpTip>
            Finish before you start. Doing: at most {data.limits.wipItems} work items can be in progress at once, across all businesses, and at
            most {data.limits.wipIdeas} planned ideas can have open work. New ideas wait here and are decided once a week: plan, put
            off or drop.
            {inProgressNames.length ? ` In progress now: ${inProgressNames.join(", ")}.` : ""}
          </HelpTip>
          <span className="flex-1 sm:w-1" />
          <ActionButton onClick={startWeekly} tone={groups.inbox.length ? "accent" : "outline"} className="whitespace-nowrap">
            Weekly plan{groups.inbox.length ? ` · ${groups.inbox.length}` : ""}
          </ActionButton>
        </div>
      </Panel>

      <Panel className="overflow-hidden">
        <div className="flex gap-1 p-1.5 border-b border-edge overflow-x-auto" role="tablist" aria-label="Ideas">
          {VIEWS.map((v) => {
            const isActive = v.key === view;
            const count = groups[v.key].length;
            return (
              <button
                key={v.key}
                type="button"
                role="tab"
                aria-selected={isActive}
                onClick={() => setView(v.key)}
                className={`shrink-0 px-3 py-1.5 rounded-lg text-sm font-medium transition-colors ${
                  isActive ? "bg-primary-soft text-primary" : "text-fg-muted hover:bg-surface-hover hover:text-fg"
                }`}
              >
                {v.label}
                {count ? <span className="ml-1.5 text-xs tabular-nums opacity-75">{count}</span> : null}
              </button>
            );
          })}
        </div>
        {list.length ? (
          <ul className="divide-y divide-edge">
            {list.map((idea) => (
              <IdeaRow
                key={idea.id}
                idea={idea}
                state={view}
                items={itemsByIdea.get(idea.id) || []}
                businessName={businessName.get(idea.business) || ""}
                onOpen={(i) => setOpenId(i.id)}
              />
            ))}
          </ul>
        ) : (
          <p className="px-4 py-10 text-center text-sm text-fg-muted">
            {
              {
                inbox: "Nothing waiting. New ideas land here.",
                later: "Nothing put off.",
                active: "No planned idea has open work.",
                done: "Nothing finished yet.",
                dropped: "Nothing dropped.",
              }[view]
            }
          </p>
        )}
      </Panel>

      <ModalShell
        open={!!openIdea}
        onClose={closeIdea}
        title={openIdea ? (["active", "done"].includes(stateOf(openIdea)) ? openIdea.title : "Idea") : ""}
        size="lg"
        headerRight={
          openIdea && stateOf(openIdea) !== "active" ? (
            <button
              type="button"
              onClick={() => deleteIdea(openIdea)}
              className="p-1 rounded-lg text-fg-subtle hover:text-danger hover:bg-surface-hover"
              aria-label="Delete idea"
            >
              <IconTrash className="w-4 h-4" />
            </button>
          ) : null
        }
      >
        {openIdea ? (
          <div className="p-5">
            <IdeaEditor
              key={openIdea.id}
              idea={openIdea}
              state={stateOf(openIdea)}
              items={itemsByIdea.get(openIdea.id) || []}
              businesses={data.businesses}
              ideasFull={ideasFull}
              busy={busy}
              onDraft={onDraft}
              onAction={async (action, draft, extra) => {
                const ok = await decide(openIdea, action, draft, extra);
                if (ok) {
                  draftRef.current = null;
                  setOpenId(null);
                }
              }}
            />
          </div>
        ) : null}
      </ModalShell>

      <ModalShell
        open={!!weekly}
        onClose={closeWeekly}
        title="Weekly plan"
        subtitle={weekly && weeklyIdea ? `${weekly.index + 1} of ${weekly.queue.length}` : undefined}
        size="lg"
        headerRight={
          weeklyIdea ? (
            <ActionButton size="sm" tone="ghost" onClick={async () => {
              await saveDraft(weeklyIdea, draftRef.current);
              draftRef.current = null;
              nextWeekly();
            }}>
              Skip
            </ActionButton>
          ) : null
        }
      >
        <div className="p-5">
          {weeklyIdea ? (
            <IdeaEditor
              key={weeklyIdea.id}
              idea={weeklyIdea}
              state={stateOf(weeklyIdea)}
              items={itemsByIdea.get(weeklyIdea.id) || []}
              businesses={data.businesses}
              ideasFull={ideasFull}
              busy={busy}
              onDraft={onDraft}
              onAction={async (action, draft, extra) => {
                const ok = await decide(weeklyIdea, action, draft, extra);
                if (ok) {
                  draftRef.current = null;
                  nextWeekly();
                }
              }}
            />
          ) : (
            <div className="py-8 text-center space-y-3">
              <p className="text-base font-semibold text-fg">Inbox decided.</p>
              <p className="text-sm text-fg-muted">
                {activeCount} of {data.limits.wipIdeas} ideas active, {data.inProgress.length} of {data.limits.wipItems} work items in
                progress.
              </p>
              <ActionButton tone="primary" onClick={closeWeekly}>
                Done
              </ActionButton>
            </div>
          )}
        </div>
      </ModalShell>
    </div>
  );
}
