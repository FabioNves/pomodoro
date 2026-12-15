import test from "node:test";
import assert from "node:assert/strict";
import { criticalPath, soloSchedule, workCalendar, addDays, daysBetween } from "../src/lib/business/engine.js";

// A textbook network: A(3) → B(4) → D(2); A → C(2) → D.
const tasks = [
  { id: "A", hours: 3 },
  { id: "B", hours: 4 },
  { id: "C", hours: 2 },
  { id: "D", hours: 2 },
];
const edges = [
  { item: "B", dependsOn: "A" },
  { item: "C", dependsOn: "A" },
  { item: "D", dependsOn: "B" },
  { item: "D", dependsOn: "C" },
];

test("CPM forward and backward pass, slack and the critical path", () => {
  const cpm = criticalPath(tasks, edges);
  assert.equal(cpm.length, 9);
  const c = cpm.byId.get("C");
  assert.deepEqual([c.es, c.ef, c.ls, c.lf, c.slack], [3, 5, 5, 7, 2]);
  assert.equal(c.critical, false);
  assert.deepEqual(cpm.critical, ["A", "B", "D"]);
  assert.deepEqual(cpm.order[0], "A");
});

test("CPM survives a loop and edges to missing tasks", () => {
  const cpm = criticalPath(
    [{ id: "x", hours: 1 }, { id: "y", hours: 1 }],
    [{ item: "x", dependsOn: "y" }, { item: "y", dependsOn: "x" }, { item: "x", dependsOn: "gone" }],
  );
  assert.equal(cpm.order.length, 2);
  assert.equal(cpm.length, 2);
});

test("one person works through the tasks one at a time, critical first", () => {
  const cpm = criticalPath(tasks, edges);
  const solo = soloSchedule(tasks, edges, cpm.byId);
  assert.equal(solo.length, 11);
  // After A, B (critical) goes before C (2 h slack).
  assert.deepEqual(solo.byId.get("B"), { start: 3, finish: 7 });
  assert.deepEqual(solo.byId.get("C"), { start: 7, finish: 9 });
  assert.deepEqual(solo.byId.get("D"), { start: 9, finish: 11 });
});

test("work in progress goes first in the solo plan", () => {
  const list = [{ id: "a", hours: 2 }, { id: "b", hours: 2, inProgress: true }];
  const solo = soloSchedule(list, [], criticalPath(list, []).byId);
  assert.equal(solo.byId.get("b").start, 0);
  assert.equal(solo.byId.get("a").start, 2);
});

test("the work calendar skips weekends and ends a full day on that day", () => {
  // 2026-12-18 is a Friday.
  const cal = workCalendar({ hoursPerDay: 4, workdays: [1, 2, 3, 4, 5], from: "2026-12-18" });
  assert.equal(cal.at(0).day, "2026-12-18");
  assert.equal(cal.at(4, { end: true }).day, "2026-12-18");
  assert.equal(cal.at(4).day, "2026-12-21");
  assert.equal(cal.at(6).offset, 3.5);
  const every = workCalendar({ hoursPerDay: 8, workdays: [], from: "2026-12-18" });
  assert.equal(every.at(16).day, "2026-12-20");
  assert.equal(addDays("2026-12-31", 1), "2027-01-01");
  assert.equal(daysBetween("2026-12-15", "2027-01-15"), 31);
});

test("the plan across businesses: solo shares one person, parallel keeps CPM", async () => {
  const { planSchedule } = await import("../src/lib/business/engine.js");
  const e = (h) => ({ optimistic: h, likely: h, pessimistic: h });
  const input = {
    businesses: [{ id: "p", name: "PomoDRIVE" }, { id: "l", name: "Lexis" }],
    items: [
      { id: "a", business: "p", title: "A", status: "not_started", estimate: e(4) },
      { id: "b", business: "p", title: "B", status: "not_started", estimate: e(4) },
      { id: "c", business: "l", title: "C", status: "not_started", estimate: e(4) },
      { id: "d", business: "l", title: "D", status: "completed", estimate: e(9) },
      { id: "x", business: "l", title: "X", status: "not_started", estimate: null },
    ],
    dependencies: [{ item: "b", dependsOn: "a" }, { item: "c", dependsOn: "d" }],
    hoursPerDay: 4,
    workdays: [],
    today: "2026-12-15",
  };
  const solo = planSchedule({ ...input, mode: "solo" });
  assert.equal(solo.finishDay, "2026-12-17");
  assert.equal(solo.totalHours, 12);
  assert.equal(solo.missing, 1);
  assert.equal(solo.rows.find((r) => r.id === "d"), undefined);
  const parallel = planSchedule({ ...input, mode: "parallel" });
  assert.equal(parallel.finishDay, "2026-12-16");
  assert.equal(parallel.rows.find((r) => r.id === "c").startDay, "2026-12-15");
  assert.equal(parallel.businesses.find((b) => b.id === "p").critical, 2);
});
