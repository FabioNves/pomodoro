// Areas that stand for movez-studio organizations (server only): giving an
// org its area, and merging an area with an org. The decisions are pure, in
// src/lib/business/studioMerge.js; this file reads and writes the database.

import mongoose from "mongoose";
import { connectToDB } from "@/lib/db";
import Project from "@/models/Project";
import Task from "@/models/Task";
import ProjectMilestone from "@/models/ProjectMilestone";
import Goal from "@/models/Goal";
import RoutineTask from "@/models/RoutineTask";
import RoutineTaskColumn from "@/models/RoutineTaskColumn";
import WeekPlan from "@/models/WeekPlan";
import Business from "@/models/Business";
import BusinessIdea from "@/models/BusinessIdea";
import NotebookFolder from "@/models/NotebookFolder";
import NotebookDocument from "@/models/NotebookDocument";
import Session from "@/models/Session";
import { AREA_NAME_MAX, planStudioMerge } from "@/lib/business/studioMerge";

const escapeRegex = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const NO_ORG = [{ studioOrg: null }, { studioOrg: { $exists: false } }, { studioOrg: "" }];

/**
 * The org's area in this account: the one already connected is kept, else an
 * area of the same name with no Studio org is connected, else one is made.
 * @returns {Promise<{ area: object, created: boolean, linked: boolean }>} `area` is the Project document.
 */
export async function linkOrgArea(userId, { orgId, name }) {
  await connectToDB();
  const base = { user: String(userId), isTemporary: { $ne: true } };
  const connected = await Project.findOne({ ...base, studioOrg: orgId });
  if (connected) return { area: connected, created: false, linked: false };
  const clean = String(name || "").trim();
  const same = await Project.findOne({ ...base, name: new RegExp(`^\\s*${escapeRegex(clean)}\\s*$`, "i"), $or: NO_ORG });
  if (same) {
    same.studioOrg = orgId;
    await same.save();
    return { area: same, created: false, linked: true };
  }
  const area = await Project.create({ name: clean.slice(0, AREA_NAME_MAX), user: String(userId), isTemporary: false, studioOrg: orgId });
  return { area, created: true, linked: false };
}

async function accountAreas(userId) {
  const rows = await Project.find({ user: String(userId), isTemporary: { $ne: true } }).select("name studioOrg").lean();
  return rows.map((a) => ({ id: String(a._id), name: a.name, studioOrg: a.studioOrg || null }));
}

/** What would move out of `fromId`: counts per kind, for the confirm step. */
async function countIn(user, fromId) {
  const from = new mongoose.Types.ObjectId(fromId);
  const [tasks, milestones, cycles] = await Promise.all([
    Task.countDocuments({ user, project: from }),
    ProjectMilestone.countDocuments({ user, project: from }),
    RoutineTask.countDocuments({ user, project: from }),
  ]);
  return { tasks, projects: milestones, cycles };
}

/**
 * Plan a merge, and with `apply` carry it out.
 * @returns {Promise<{ ok: false, status: number, error: string } | { ok: true, area: object|null, plan: object, mergedFrom: {id,name}|null, moved: object }>}
 *   Without `apply`, `moved` holds what would move and `area` is null.
 */
export async function mergeAreaWithOrg(userId, { areaId, org }, { apply = false } = {}) {
  await connectToDB();
  const user = String(userId);
  const plan = planStudioMerge({ areaId, areas: await accountAreas(user), org });
  if (!plan.ok) return plan;
  const moved = plan.remove ? await countIn(user, plan.remove.id) : { tasks: 0, projects: 0, cycles: 0 };
  if (!apply) return { ok: true, area: null, plan, mergedFrom: plan.remove, moved };

  const to = new mongoose.Types.ObjectId(plan.target.id);
  if (plan.remove) {
    const from = new mongoose.Types.ObjectId(plan.remove.id);
    const fromId = plan.remove.id;
    await Task.updateMany({ user, project: from }, { $set: { project: to } });
    await ProjectMilestone.updateMany({ user, project: from }, { $set: { project: to } });
    await Goal.updateMany({ user, area: from }, { $set: { area: to } });
    await RoutineTask.updateMany({ user, project: from }, { $set: { project: to } });
    await RoutineTaskColumn.updateMany({ user, project: from }, { $set: { project: to } });
    // Week plans list their areas and name one on each week task.
    await WeekPlan.updateMany({ user, projects: from }, { $addToSet: { projects: to } });
    await WeekPlan.updateMany({ user, projects: from }, { $pull: { projects: from } });
    await WeekPlan.updateMany(
      { user, "days.tasks.project": from },
      { $set: { "days.$[].tasks.$[t].project": to } },
      { arrayFilters: [{ "t.project": from }] },
    );
    // One business per area: the removed area's business comes along only when the chosen area has none.
    const [hasBusiness, otherBusiness] = await Promise.all([
      Business.exists({ user, area: plan.target.id }),
      Business.findOne({ user, area: fromId }).select("_id"),
    ]);
    if (otherBusiness) await Business.updateOne({ _id: otherBusiness._id }, { $set: { area: hasBusiness ? null : plan.target.id } });
    await BusinessIdea.updateMany({ user, area: fromId }, { $set: { area: plan.target.id } });
    // The removed area's notebook folder: its notes join the chosen area's folder, or it becomes that folder.
    const [fromFolder, toFolder] = await Promise.all([
      NotebookFolder.findOne({ user, area: fromId }).select("_id"),
      NotebookFolder.findOne({ user, area: plan.target.id }).select("_id"),
    ]);
    if (fromFolder && toFolder) {
      await NotebookFolder.updateMany({ user, parent: fromFolder._id }, { $set: { parent: toFolder._id } });
      await NotebookDocument.updateMany({ user, folder: fromFolder._id }, { $set: { folder: toFolder._id } });
      await NotebookFolder.deleteOne({ _id: fromFolder._id });
    } else if (fromFolder) {
      await NotebookFolder.updateOne({ _id: fromFolder._id }, { $set: { area: plan.target.id } });
    }
    await Project.deleteOne({ _id: from, user });
  }

  // Timer sessions are filed under the area's name: follow the rename.
  if (plan.renamedFrom.length) {
    await Session.updateMany({ user, "currentProject.title": { $in: plan.renamedFrom } }, { $set: { "currentProject.title": plan.target.name } });
    await Session.updateMany(
      { user, "tasks.brand.title": { $in: plan.renamedFrom } },
      { $set: { "tasks.$[t].brand.title": plan.target.name } },
      { arrayFilters: [{ "t.brand.title": { $in: plan.renamedFrom } }] },
    );
  }

  const area = await Project.findOneAndUpdate(
    { _id: to, user },
    { $set: { name: plan.target.name, studioOrg: plan.target.studioOrg } },
    { new: true },
  ).lean();
  return { ok: true, area, plan, mergedFrom: plan.remove, moved };
}
