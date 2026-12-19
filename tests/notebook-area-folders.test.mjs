import { test } from "node:test";
import assert from "node:assert/strict";
import { planAreaFolders } from "../src/lib/notebook/areaFoldersPlan.js";

const area = (id, name, headerColor = null) => ({ _id: id, name, headerColor });
const folder = (id, name, extra = {}) => ({ _id: id, name, parent: null, area: null, order: 0, ...extra });

test("a new area gets its own top-level folder, after the others", () => {
  const ops = planAreaFolders({ userId: "u", areas: [area("a1", "Lexis Hub")], folders: [folder("f1", "Ideas", { order: 3 })] });
  assert.equal(ops.length, 1);
  assert.deepEqual(ops[0].updateOne.filter, { user: "u", area: "a1" });
  assert.equal(ops[0].updateOne.upsert, true);
  assert.deepEqual(ops[0].updateOne.update.$setOnInsert, { user: "u", area: "a1", name: "Lexis Hub", areaColor: null, parent: null, order: 4 });
});

test("a top-level folder with the area's name is adopted, not duplicated", () => {
  const ops = planAreaFolders({ userId: "u", areas: [area("a1", "Lexis Hub")], folders: [folder("f1", " lexis hub ")] });
  assert.equal(ops.length, 1);
  assert.deepEqual(ops[0].updateOne.update, { $set: { area: "a1", name: "Lexis Hub", areaColor: null } });
});

test("a nested folder with the same name is not adopted", () => {
  const ops = planAreaFolders({ userId: "u", areas: [area("a1", "Lexis Hub")], folders: [folder("f1", "Lexis Hub", { parent: "p" })] });
  assert.equal(ops[0].updateOne.upsert, true);
});

test("the folder follows a renamed area; nothing to do when in step", () => {
  const renamed = planAreaFolders({ userId: "u", areas: [area("a1", "Lexis")], folders: [folder("f1", "Lexis Hub", { area: "a1" })] });
  assert.deepEqual(renamed[0].updateOne.update, { $set: { name: "Lexis" } });
  assert.equal(planAreaFolders({ userId: "u", areas: [area("a1", "Lexis")], folders: [folder("f1", "Lexis", { area: "a1" })] }).length, 0);
});

test("a deleted area's folder becomes a plain folder", () => {
  const ops = planAreaFolders({ userId: "u", areas: [], folders: [folder("f1", "Old area", { area: "gone" })] });
  assert.deepEqual(ops, [{ updateOne: { filter: { _id: "f1", user: "u" }, update: { $set: { area: null } } } }]);
});

test("the folder takes the area's colour, and follows it", () => {
  const made = planAreaFolders({ userId: "u", areas: [area("a1", "Lexis", "purple")], folders: [] });
  assert.equal(made[0].updateOne.update.$setOnInsert.areaColor, "purple");
  const changed = planAreaFolders({ userId: "u", areas: [area("a1", "Lexis", "green")], folders: [folder("f1", "Lexis", { area: "a1", areaColor: "purple" })] });
  assert.deepEqual(changed[0].updateOne.update, { $set: { areaColor: "green" } });
});
