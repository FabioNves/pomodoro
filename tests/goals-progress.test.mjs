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

test("a goal with a number is as far along as that number", async () => {
  const { measureProgress, progressText } = await import("../src/lib/goals.mjs");
  const typed = { _id: "g1", measure: { source: "typed", label: "paying users", target: 500, value: 320 } };
  assert.deepEqual(measureProgress(typed), { value: 320, target: 500, label: "paying users", percent: 64, error: "" });
  const p = goalProgress(typed, [{ _id: "p1", servesGoal: "g1", status: "completed" }]);
  assert.equal(p.percent, 64);
  assert.equal(p.done, 1);
  assert.equal(progressText(p), "320 / 500 paying users");
  // Timer and Studio values come from the server (`measured`); a missing one shows a dash and its reason.
  const studio = { _id: "g2", measure: { source: "studio", label: "visits", target: 1000, figure: "stat:ga" }, measured: { value: null, error: "not linked" } };
  assert.equal(goalProgress(studio, []).percent, 0);
  assert.match(progressText(goalProgress(studio, [])), /^– \/ 1\D?000 visits$/);
  assert.equal(measureProgress(studio).error, "not linked");
  assert.equal(measureProgress({ measure: { source: "timer", target: 10 }, measured: { value: 25 } }).percent, 100);
  assert.equal(measureProgress({ measure: { source: "typed", target: 0, value: 3 } }), null);
});

test("goal schema keeps only a measure's own keys and needs a target", async () => {
  const { goalCreateSchema } = await import("../src/lib/goalSchema.mjs");
  const base = { outcome: "Grow", deadline: "2026-12-31", cadence: "year", periodStart: "2026-01-01" };
  const ok = goalCreateSchema.parse({ ...base, measure: { source: "typed", target: "500", value: "", label: "users", extra: 1 } });
  assert.deepEqual(ok.measure, { source: "typed", label: "users", target: 500, value: null, figure: "", scope: "area" });
  assert.equal(goalCreateSchema.safeParse({ ...base, measure: { source: "typed", target: 0 } }).success, false);
  assert.equal(goalCreateSchema.safeParse({ ...base, measure: { source: "studio", target: 5 } }).success, false);
  assert.equal(goalCreateSchema.parse(base).measure, null);
});
