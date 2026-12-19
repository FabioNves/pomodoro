// Server only. Every area (a Planner project: Lexis Hub, D-Movez…) has its own
// notebook folder, made the first time the notebook loads after the area
// exists. The area owns it: the folder takes the area's name, cannot be
// renamed or deleted on its own, and turns into a plain folder (notes kept)
// when the area is deleted. A top-level folder that already has the area's
// name is adopted instead of making a second one.

import NotebookFolder from "@/models/NotebookFolder";
import Project from "@/models/Project";
import { LIMITS } from "./server";
import { planAreaFolders } from "./areaFoldersPlan.js";

export async function ensureAreaFolders(userId) {
  const user = String(userId);
  const [areas, folders] = await Promise.all([
    Project.find({ user, isTemporary: { $ne: true } }).select("name headerColor").lean(),
    NotebookFolder.find({ user }).select("name parent area areaColor order").lean(),
  ]);
  const ops = planAreaFolders({ userId: user, areas, folders, maxName: LIMITS.folderName });
  if (!ops.length) return;
  try {
    await NotebookFolder.bulkWrite(ops, { ordered: false });
  } catch (error) {
    // Two loads at once: the other one made the folder (unique user + area).
    if (error?.code !== 11000 && !error?.writeErrors?.every?.((e) => e.code === 11000)) throw error;
  }
}
