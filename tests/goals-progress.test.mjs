import { test } from "node:test";
import assert from "node:assert/strict";
import { goalProgress, goalsOfArea, projectsServing } from "../src/lib/goals.mjs";

const goal = { _id: "g1", completed: false };
const projects = [
  { _id: "p1", servesGoal: "g1", status: "completed" },
  { _id: "p2", servesGoal: { _id: "g1" }, status: "active" },
  { _id: "p3", servesGoal: "g1", status: "planned" },
  { _id: "p4", servesGoal: "g2", status: "completed" },
  { _id: "p5", servesGoal: null, status: "completed" },
];

test("progress comes from the projects serving the goal", () => {
  assert.deepEqual(projectsServing(goal, projects).map((p) => p._id), ["p1", "p2", "p3"]);
  assert.deepEqual(goalProgress(goal, projects), { manual: false, total: 3, done: 1, percent: 33 });
});

test("a goal no project serves is ticked by hand", () => {
  assert.deepEqual(goalProgress({ _id: "g9", completed: false }, projects), { manual: true, total: 0, done: 0, percent: 0 });
  assert.equal(goalProgress({ _id: "g9", completed: true }, projects).percent, 100);
  assert.equal(goalProgress(goal, undefined).manual, true);
});

test("goalsOfArea keeps the area's goals, never personal ones", () => {
  const goals = [{ _id: "a", area: "x" }, { _id: "b", area: null }, { _id: "c", area: { _id: "x" } }, { _id: "d", area: "y" }, { _id: "e" }];
  assert.deepEqual(goalsOfArea(goals, "x").map((g) => g._id), ["a", "c"]);
  assert.deepEqual(goalsOfArea(goals, { _id: "y" }).map((g) => g._id), ["d"]);
  assert.deepEqual(goalsOfArea(goals, null), []);
});
