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

test("PERT: the normal curve, an estimate's variance and the variance along the critical path", async () => {
  const { normalCdf, estimateVariance, pathVariance, criticalPath, chanceToFinish, PERT_Z90 } = await import("../src/lib/business/engine.js");
  assert.ok(Math.abs(normalCdf(0) - 0.5) < 1e-7);
  assert.ok(Math.abs(normalCdf(PERT_Z90) - 0.9) < 1e-4);
  assert.ok(Math.abs(normalCdf(-1.96) - 0.025) < 1e-4);
  assert.ok(Math.abs(estimateVariance({ optimistic: 1, likely: 2, pessimistic: 9 }) - 16 / 9) < 1e-9);
  assert.equal(estimateVariance(null), 0);
  // A(3)→B(4)→D(2) is critical, A→C(2)→D is not: only A, B and D count.
  const tasks = [
    { id: "A", hours: 3, variance: 1 },
    { id: "B", hours: 4, variance: 4 },
    { id: "C", hours: 2, variance: 9 },
    { id: "D", hours: 2, variance: 0.25 },
  ];
  const edges = [{ item: "B", dependsOn: "A" }, { item: "C", dependsOn: "A" }, { item: "D", dependsOn: "B" }, { item: "D", dependsOn: "C" }];
  const paths = pathVariance(tasks, edges, criticalPath(tasks, edges).byId);
  assert.equal(paths.get("D"), 5.25);
  assert.equal(paths.get("C"), 10);
  // No spread: certain either way.
  assert.equal(chanceToFinish(10, 0, 12), 1);
  assert.equal(chanceToFinish(10, 0, 8), 0);
});

test("the plan gives a 90% date and the chance of meeting a target", async () => {
  const { planSchedule } = await import("../src/lib/business/engine.js");
  const input = {
    businesses: [{ id: "p", name: "PomoDRIVE", target: "2026-12-17" }, { id: "l", name: "Lexis" }],
    items: [
      // mean (1 + 16 + 19) / 6 = 6 h, sigma (19 − 1) / 6 = 3 h
      { id: "a", business: "p", title: "A", status: "in_progress", estimate: { optimistic: 1, likely: 4, pessimistic: 19 } },
      { id: "b", business: "p", title: "B", status: "not_started", estimate: { optimistic: 4, likely: 4, pessimistic: 4 } },
      { id: "c", business: "l", title: "C", status: "not_started", estimate: { optimistic: 2, likely: 2, pessimistic: 2 } },
    ],
    dependencies: [{ item: "b", dependsOn: "a" }],
    hoursPerDay: 4,
    workdays: [],
    today: "2026-12-15",
  };
  const solo = planSchedule({ ...input, mode: "solo" });
  const p = solo.businesses.find((b) => b.id === "p");
  // a (in progress) first, then Lexis's c (it can start earlier), then b:
  // PomoDRIVE is done after 12 h, at the end of day 3.
  assert.equal(p.finishDay, "2026-12-17");
  assert.equal(p.sigma, 3);
  // 12 + 1.2816 × 3 = 15.8 h → the fourth day.
  assert.equal(p.finish90Day, "2026-12-18");
  // Three days of 4 h = 12 h by the target, exactly the mean: a coin toss.
  assert.ok(Math.abs(p.chance - 0.5) < 1e-6);
  assert.equal(solo.businesses.find((b) => b.id === "l").chance, null);
  // Lexis comes after a, so it carries a's uncertainty too.
  assert.equal(solo.businesses.find((b) => b.id === "l").sigma, 3);
  assert.equal(solo.sigma, 3);
  assert.equal(solo.finish90Day, "2026-12-18");

  const parallel = planSchedule({ ...input, mode: "parallel" });
  assert.equal(parallel.businesses.find((b) => b.id === "l").sigma, 0);
  assert.equal(parallel.businesses.find((b) => b.id === "l").finish90Day, "2026-12-15");
  assert.equal(parallel.businesses.find((b) => b.id === "p").sigma, 3);
});

test("links out: web addresses and pages of this app only", async () => {
  const { isSafeHref, isExternalHref, linkLabel } = await import("../src/lib/business/links.js");
  assert.equal(isSafeHref("https://www.lexis-hub.com/admin"), true);
  assert.equal(isSafeHref("/operations?section=plan"), true);
  assert.equal(isSafeHref("javascript:alert(1)"), false);
  assert.equal(isSafeHref("//evil.example"), false);
  assert.equal(isSafeHref("/\\evil.example"), false);
  assert.equal(isSafeHref("ftp://files.example"), false);
  assert.equal(isSafeHref("https://a b.com"), false);
  assert.equal(isExternalHref("/operations"), false);
  assert.equal(linkLabel("https://www.lexis-hub.com/admin"), "lexis-hub.com");
  assert.equal(linkLabel("/operations"), "Open");
});
