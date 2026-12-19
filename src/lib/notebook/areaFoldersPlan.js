// Pure (browser, server and tests): the writes that give every area its
// notebook folder. See areaFolders.js.

const sameName = (a, b) => String(a).trim().toLowerCase() === String(b).trim().toLowerCase();

/** Pure: the writes that bring the folders in line with the areas. */
export function planAreaFolders({ userId, areas, folders, maxName = 120 }) {
  const user = String(userId);
  const nameOf = (area) => String(area.name).trim().slice(0, maxName) || "Area";
  const areaIds = new Set(areas.map((a) => String(a._id)));
  const byArea = new Map(folders.filter((f) => f.area).map((f) => [f.area, f]));
  const free = folders.filter((f) => !f.area && !f.parent);
  let order = Math.max(-1, ...folders.filter((f) => !f.parent).map((f) => f.order ?? 0)) + 1;
  const ops = [];
  for (const f of folders) {
    if (f.area && !areaIds.has(f.area)) ops.push({ updateOne: { filter: { _id: f._id, user }, update: { $set: { area: null } } } });
  }
  for (const area of areas) {
    const id = String(area._id);
    const name = nameOf(area);
    const areaColor = area.headerColor || null;
    const own = byArea.get(id);
    if (own) {
      const set = {};
      if (own.name !== name) set.name = name;
      if ((own.areaColor || null) !== areaColor) set.areaColor = areaColor;
      if (Object.keys(set).length) ops.push({ updateOne: { filter: { _id: own._id, user }, update: { $set: set } } });
      continue;
    }
    const same = free.find((f) => sameName(f.name, name));
    if (same) {
      free.splice(free.indexOf(same), 1);
      ops.push({ updateOne: { filter: { _id: same._id, user, area: null }, update: { $set: { area: id, name, areaColor } } } });
      continue;
    }
    ops.push({
      updateOne: {
        filter: { user, area: id },
        update: { $setOnInsert: { user, area: id, name, areaColor, parent: null, order: order++ } },
        upsert: true,
      },
    });
  }
  return ops;
}
