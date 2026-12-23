import test from "node:test";
import assert from "node:assert/strict";
import { buildPlanGroups, isPlannedTask, planInputOf, typedDates } from "../src/lib/business/planGroups.js";
import { planSchedule } from "../src/lib/business/engine.js";

const e = (h) => ({ optimistic: h, likely: h, pessimistic: h });

test("the Plan groups by area, keeps unlinked businesses and leaves everyday tasks out", () => {
  const plan = buildPlanGroups({
    areas: [{ id: "lx", name: "Lexis Hub" }, { id: "ue", name: "UniEuropeia" }, { id: "me", name: "My tasks" }],
    businesses: [
      { id: "b1", name: "Lexis Hub", area: "lx", currency: "EUR", target: "2027-01-31", link: null, studioOrg: null },
      { id: "b2", name: "D-Movez", area: null, currency: "EUR", target: null, link: null, studioOrg: null },
    ],
    tasks: [
      { id: "t1", area: "lx", project: "m1", title: "Booking page", status: "not_started", estimate: e(3), waitsOn: [] },
      { id: "t2", area: "lx", project: "m1", title: "QA", status: "not_started", estimate: e(1), waitsOn: ["t1"] },
      { id: "t3", area: "ue", project: null, topic: null, title: "Study chapter 2", status: "not_started", estimate: e(2), waitsOn: [] },
      { id: "t4", area: "me", project: null, topic: null, title: "Buy milk", status: "not_started", estimate: null, waitsOn: [] },
      { id: "t5", area: "lx", project: null, topic: "legal", title: "Trademark", status: "not_started", estimate: null, waitsOn: ["t4"] },
    ],
    items: [
      { id: "i1", business: "b1", title: "Old Lexis item", phase: "build", status: "not_started", estimate: e(2), order: 0 },
      { id: "i2", business: "b2", title: "Old D-Movez item", phase: "define", status: "in_progress", estimate: null, order: 1 },
    ],
    milestones: [{ id: "m1", area: "lx", name: "Lexis Club", kind: "project", target: "2027-01-10" }, { id: "m9", area: "me", name: "Unused", kind: "quick", target: null }],
    itemEdges: [{ item: "i1", dependsOn: "gone" }],
  });

  assert.deepEqual(plan.businesses.map((g) => [g.id, g.kind, g.businessId]), [
    ["lx", "area", "b1"],
    ["ue", "area", null],
    ["b2", "business", "b2"],
  ]);
  assert.equal(plan.businesses[0].target, "2027-01-31");
  // "My tasks" has only an everyday task: not in the Plan, nor its milestones.
  assert.deepEqual(plan.projects.map((p) => [p.id, p.business, p.target]), [["m1", "lx", "2027-01-10"]]);
  assert.deepEqual(plan.items.map((i) => [i.id, i.source, i.business]).sort(), [
    ["i1", "item", "lx"],
    ["i2", "item", "b2"],
    ["t1", "task", "lx"],
    ["t2", "task", "lx"],
    ["t3", "task", "ue"],
    ["t5", "task", "lx"],
  ]);
  assert.equal(plan.items.find((i) => i.id === "t1").areaId, "lx");
  assert.equal(plan.items.find((i) => i.id === "i1").phase, "build");
  // Old items keep their business, for the classic link.
  assert.equal(plan.items.find((i) => i.id === "i1").businessId, "b1");
  assert.equal(plan.businesses[0].businessName, "Lexis Hub");
  // Only edges between included rows.
  assert.deepEqual(plan.dependencies, [{ item: "t2", dependsOn: "t1" }]);
  assert.equal(isPlannedTask({ topic: "legal" }), true);
  assert.equal(isPlannedTask({}), false);
});

test("planSchedule draws the area groups with dates per project", () => {
  const plan = buildPlanGroups({
    areas: [{ id: "lx", name: "Lexis Hub" }],
    businesses: [{ id: "b1", name: "Lexis Hub", area: "lx", target: "2027-03-01" }],
    tasks: [
      { id: "t1", area: "lx", project: "m1", title: "Build", status: "not_started", estimate: e(4), waitsOn: [] },
      { id: "t2", area: "lx", project: "m1", title: "Test", status: "not_started", estimate: e(2), waitsOn: ["t1"] },
      { id: "t3", area: "lx", project: null, topic: "legal", title: "Register", status: "not_started", estimate: e(1), waitsOn: [] },
    ],
    milestones: [{ id: "m1", area: "lx", name: "Club", kind: "project", target: "2027-02-01" }],
  });
  const out = planSchedule({ ...plan, mode: "solo", hoursPerDay: 4, workdays: [1, 2, 3, 4, 5], today: "2026-12-16" });
  assert.equal(out.rows.length, 3);
  assert.deepEqual(out.rows.filter((r) => r.project === "m1").map((r) => r.id).sort(), ["t1", "t2"]);
  assert.equal(out.projects.length, 1);
  assert.equal(out.projects[0].open, 2);
  assert.ok(out.projects[0].finishDay);
  assert.ok(out.projects[0].chance > 0.9);
  assert.equal(out.businesses[0].target, "2027-03-01");
  // Test waits on Build.
  const [build, qa] = ["t1", "t2"].map((id) => out.rows.find((r) => r.id === id));
  assert.ok(qa.start >= build.finish - 1e-9);
});

test("typed dates reach the Plan, except a finished project's", () => {
  assert.equal(typedDates(null, null), null);
  assert.deepEqual(typedDates(null, "2027-01-06"), { start: "2027-01-06", end: "2027-01-06" });
  assert.deepEqual(typedDates("2027-01-09", "2027-01-06"), { start: "2027-01-06", end: "2027-01-09" });
  const dates = typedDates("2027-01-01", "2027-01-06");
  const plan = buildPlanGroups({
    areas: [{ id: "a", name: "Dated project, no task" }, { id: "b", name: "Finished" }, { id: "c", name: "Dated task" }, { id: "d", name: "Dated area", dates }],
    tasks: [{ id: "t1", area: "c", title: "Call", status: "not_started", estimate: null, dates }],
    milestones: [
      { id: "m1", area: "a", name: "Open", status: "planned", dates },
      { id: "m2", area: "b", name: "Done", status: "completed", dates },
    ],
  });
  assert.deepEqual(plan.businesses.map((g) => g.id), ["a", "c", "d"]);
  assert.deepEqual(plan.projects.map((p) => [p.id, p.dates]), [["m1", dates]]);
  assert.deepEqual(plan.items[0].dates, dates);
  assert.deepEqual(plan.businesses[2].dates, dates);
});

test("one area's dates count the time the other areas take", () => {
  const settings = { mode: "solo", hoursPerDay: 4, workdays: [1, 2, 3, 4, 5] };
  const task = (id, area, hours, status) => ({ id, area, project: `m-${area}`, title: id, status, estimate: e(hours) });
  const plan = buildPlanGroups({
    areas: [{ id: "a", name: "A" }, { id: "b", name: "B" }],
    tasks: [task("t1", "a", 20, "in_progress"), task("t2", "b", 4, "not_started")],
    milestones: [{ id: "m-a", area: "a", name: "MA" }, { id: "m-b", area: "b", name: "MB" }],
  });
  // Wed 16 Dec: A takes five working days, so B is done on the sixth.
  const out = planSchedule(planInputOf({ ...plan, settings }, "2026-12-16"));
  assert.equal(out.projects.find((p) => p.id === "m-b").finishDay, "2026-12-23");
});
