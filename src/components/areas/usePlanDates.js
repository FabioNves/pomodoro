"use client";

// When each project is likely to be done, for the area page: the Plan's own
// schedule (every area's open work, from the time estimates), read again a
// moment after the work changes. Part of the `business` feature (admin only
// for now), like the Plan: without it `enabled` is false and nothing loads.

import { useEffect, useMemo, useState } from "react";
import { businessApi } from "@/lib/business/client";
import { planSchedule } from "@/lib/business/engine";
import { planInputOf } from "@/lib/business/planGroups";
import { localDay } from "@/lib/business/dates";

/** What in the tasks moves the schedule: a change here reads the plan again. */
export const planStampOf = (tasks) =>
  tasks
    .map((t) => {
      const e = t.estimate || {};
      return [t._id, Boolean(t.completed), t.project, t.milestone, t.startedAt, e.optimistic, e.likely, e.pessimistic, t.waitsOn].join();
    })
    .join("|");

/** Map of project id → { day: "YYYY-MM-DD", missing } (projects with no time estimates are left out). */
export function usePlanDates(enabled, stamp) {
  const [data, setData] = useState(null);

  useEffect(() => {
    if (!enabled) return undefined;
    let live = true;
    // Late enough for a change shown at once to have been saved.
    const timer = setTimeout(async () => {
      try {
        const res = await businessApi("/api/business/schedule");
        if (live) setData(res);
      } catch (e) {
        console.error("[areas] plan dates", e);
      }
    }, 800);
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [enabled, stamp]);

  return useMemo(() => {
    const map = new Map();
    if (!enabled || !data?.settings) return map;
    for (const p of planSchedule(planInputOf(data, localDay())).projects) {
      if (p.hours > 0) map.set(p.id, { day: p.finishDay, missing: p.missing });
    }
    return map;
  }, [enabled, data]);
}
