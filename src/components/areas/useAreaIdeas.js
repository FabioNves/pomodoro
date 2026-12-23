"use client";

// The ideas of every area, for Operations → Areas. An idea (BusinessIdea)
// belongs to an area from the moment it is written down; it waits in that
// area's Inbox until it is started (it becomes a project of the area, with
// its tasks: POST /api/business/ideas/plan), put off (revisitOn) or dropped.
// There is no Inbox page any more: each area shows its own.
//
// Ideas are part of the `business` feature (admin only for now): without
// it, `enabled` is false and nothing is loaded.

import { useCallback, useEffect, useMemo, useState } from "react";
import { businessApi } from "@/lib/business/client";
import { activeIdeasOf, ideaKindOf, ideaStateOf } from "@/lib/business/engine";
import { LIMITS } from "@/lib/business/phases";
import { localDay } from "@/lib/business/dates";
import { apiJson } from "@/lib/plannerApi";

/** Quick job or project, from the size of an idea's tasks. */
export const sizeOfIdea = (tasks) => ideaKindOf(tasks, { quickHours: LIMITS.quickHours, quickTasks: LIMITS.quickTasks });

/** inbox | later | dropped for an idea still waiting (planned ones are projects now). */
export const waitingStateOf = (idea) => ideaStateOf(idea, [], localDay());

export function useAreaIdeas(enabled) {
  const [data, setData] = useState({ ideas: [], items: [] });
  const [loaded, setLoaded] = useState(false);

  const reload = useCallback(async () => {
    if (!enabled) return;
    try {
      const res = await businessApi("/api/business/ideas");
      setData({ ideas: res.ideas || [], items: res.items || [] });
    } catch (e) {
      console.error("[areas] ideas", e);
    } finally {
      setLoaded(true);
    }
  }, [enabled]);

  useEffect(() => {
    reload();
  }, [reload]);

  const replace = (idea) => setData((prev) => ({ ...prev, ideas: prev.ideas.map((i) => (i.id === idea.id ? idea : i)) }));

  // Waiting ideas by area id ("" for the ones not filed in an area yet).
  const byArea = useMemo(() => {
    const map = new Map();
    for (const idea of data.ideas) {
      if (idea.status === "planned") continue;
      const key = idea.area || "";
      if (!map.has(key)) map.set(key, []);
      map.get(key).push(idea);
    }
    return map;
  }, [data.ideas]);

  // Projects started from ideas that still have open work; at LIMITS.wipIdeas
  // a new one (not a quick job) is refused.
  const activeProjects = useMemo(() => {
    const planned = data.ideas.filter((i) => i.status === "planned");
    return activeIdeasOf(planned, data.items);
  }, [data.ideas, data.items]);

  const add = useCallback(async (areaId, { title, notes = "", tasks = [], revisitOn = null }) => {
    const { idea } = await businessApi("/api/business/ideas", {
      method: "POST",
      body: { title, notes, area: String(areaId), tasks, revisitOn },
    });
    setData((prev) => ({ ...prev, ideas: [idea, ...prev.ideas] }));
    return idea;
  }, []);

  /** PATCH an idea: title, notes, tasks, area, status (inbox | dropped), revisitOn. */
  const save = useCallback(async (idea, patch) => {
    const res = await businessApi("/api/business/ideas", { method: "PATCH", body: { id: idea.id, ...patch } });
    replace(res.idea);
    return res.idea;
  }, []);

  const remove = useCallback(async (idea) => {
    await businessApi("/api/business/ideas", { method: "DELETE", body: { id: idea.id } });
    setData((prev) => ({ ...prev, ideas: prev.ideas.filter((i) => i.id !== idea.id) }));
  }, []);

  /**
   * Start an idea: it becomes a project of its area with its tasks, then
   * gets what the project form said (name, dates, function, goal…).
   * Returns the new project's id. Throws the server's message, e.g. the
   * work-in-progress limit (code "wip_ideas").
   */
  const start = useCallback(
    async (idea, tasks, form) => {
      const res = await businessApi("/api/business/ideas/plan", {
        method: "POST",
        body: { id: idea.id, areaId: idea.area, kind: form.kind, tasks },
      });
      const fields = { ...form };
      delete fields.kind; // sent to ./plan above
      try {
        await apiJson("/api/project-milestones", { method: "PATCH", body: JSON.stringify({ id: res.project.id, ...fields }) });
      } catch (e) {
        console.error("[areas] started idea: details not saved", e);
      }
      replace(res.idea);
      reload();
      return res.project.id;
    },
    [reload],
  );

  return {
    enabled: Boolean(enabled),
    loaded,
    ideas: data.ideas,
    byArea,
    activeProjects,
    full: activeProjects.length >= LIMITS.wipIdeas,
    add,
    save,
    remove,
    start,
    reload,
  };
}
