// Today's value of each goal's number (Goal.measure, server only): focus hours from the timer, or a figure of
// the movez-studio organization linked to the goal's area. Typed numbers need nothing here. Never throws: a value
// that can't be read comes back as { value: null, error }.

import Session from "@/models/Session";
import Project from "@/models/Project";
import { studioFiguresFor } from "@/lib/integrations/studioOrgs";

const escapeRegex = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const dayStart = (d) => new Date(`${d}T00:00:00`);
const dayAfter = (d) => { const x = dayStart(d); x.setDate(x.getDate() + 1); return x; };

/** Focus hours in [from, to] (calendar days): every session, or those the timer labelled with the area's name. */
async function timerHours(userId, from, to, areaName) {
  const match = { user: String(userId), isTemporary: { $ne: true }, date: { $gte: dayStart(from), $lt: dayAfter(to) } };
  if (areaName) match["currentProject.title"] = new RegExp(`^${escapeRegex(areaName.trim())}$`, "i");
  const [row] = await Session.aggregate([{ $match: match }, { $group: { _id: null, minutes: { $sum: "$focusTime" } } }]);
  return Math.round(((row?.minutes || 0) / 60) * 10) / 10;
}

/**
 * @param {object[]} goals  plain goal objects (lean or toObject())
 * @returns {Promise<Map<string, { value: number|null, error?: string }>>} by goal id
 */
export async function measureGoals(goals, { userId, email }) {
  const out = new Map();
  const measured = goals.filter((g) => g.measure && g.measure.source !== "typed");
  if (!measured.length) return out;
  const areaIds = [...new Set(measured.map((g) => g.area && String(g.area)).filter(Boolean))];
  const areas = new Map((areaIds.length ? await Project.find({ _id: { $in: areaIds }, user: String(userId) }).select("name studioOrg").lean() : []).map((a) => [String(a._id), a]));
  await Promise.all(measured.map(async (g) => {
    const id = String(g._id), m = g.measure, area = g.area ? areas.get(String(g.area)) : null;
    try {
      if (m.source === "timer") {
        if (m.scope === "area" && !area) return out.set(id, { value: null, error: "Give the goal an area, or count all your hours." });
        return out.set(id, { value: await timerHours(userId, g.periodStart, g.deadline, m.scope === "area" ? area.name : "") });
      }
      if (!area?.studioOrg) return out.set(id, { value: null, error: "The goal's area isn't linked to a Movez-Studio organization." });
      const studio = await studioFiguresFor(userId, email, area.studioOrg, { from: g.periodStart, to: g.deadline });
      if (!studio.connected) return out.set(id, { value: null, error: studio.message });
      const fig = studio.figures.find((f) => f.id === m.figure);
      if (!fig) return out.set(id, { value: null, error: "Movez-Studio no longer has this number." });
      out.set(id, { value: fig.value ?? null, ...(fig.error ? { error: fig.error } : {}) });
    } catch (error) {
      console.error("measure goal", id, error);
      out.set(id, { value: null, error: "Could not read this number." });
    }
  }));
  return out;
}

/** Goals as JSON, each measured one with `measured`. */
export async function withMeasured(goals, auth) {
  const plain = goals.map((g) => (typeof g.toObject === "function" ? g.toObject() : g));
  const values = await measureGoals(plain, auth);
  return plain.map((g) => (values.has(String(g._id)) ? { ...g, measured: values.get(String(g._id)) } : g));
}
