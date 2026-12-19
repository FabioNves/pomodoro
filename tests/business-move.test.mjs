import { test } from "node:test";
import assert from "node:assert/strict";

const { planMove } = await import("../src/lib/business/move.js");
const e = (h) => ({ optimistic: h, likely: h, pessimistic: h });
const item = (id, fields = {}) => ({
  id,
  phaseKey: "build",
  area: "Processes",
  order: 0,
  title: id.toUpperCase(),
  description: "",
  notes: "",
  status: "not_started",
  estimate: null,
  crash: null,
  link: null,
  startedAt: null,
  idea: null,
  movedTo: null,
  ...fields,
});

test("moving to the Planner keeps the business's phase and order sequence after the area's tasks", () => {
  const plan = planMove({
    items: [
      item("c", { phaseKey: "launch", order: 0 }),
      item("b", { phaseKey: "define", area: "Business identity", order: 2 }),
      item("a", { phaseKey: "define", area: "Business identity", order: 1 }),
    ],
    lastOrder: 7,
  });
  assert.deepEqual(plan.tasks.map((t) => [t.key, t.order]), [["a", 8], ["b", 9], ["c", 10]]);
  assert.equal(planMove({ items: [item("x")] }).tasks[0].order, 0);
});

test("standing work gets a topic; an idea's items go into its project instead", () => {
  const plan = planMove({
    items: [
      item("legal", { phaseKey: "define", area: "Legal & admin" }),
      item("team", { phaseKey: "build", area: "Team responsibilities" }),
      item("club1", { idea: "i1", estimate: e(3) }),
      item("club2", { idea: "i1", estimate: e(3) }),
      item("orphan", { idea: "gone", phaseKey: "operate", area: "Finance" }),
    ],
    ideas: [{ id: "i1", title: "Lexis Club", notes: " A speaking club ", kind: null, project: null }],
  });
  const byKey = new Map(plan.tasks.map((t) => [t.key, t]));
  assert.equal(byKey.get("legal").topic, "legal");
  assert.equal(byKey.get("team").topic, "team");
  assert.equal(byKey.get("club1").topic, null);
  assert.equal(byKey.get("club1").projectIdea, "i1");
  assert.equal(byKey.get("club1").idea, "i1");
  // An idea that is not planned has no project: its item is standing work.
  assert.equal(byKey.get("orphan").projectIdea, null);
  assert.equal(byKey.get("orphan").topic, "money");
  assert.deepEqual(plan.projects, [{ idea: "i1", name: "Lexis Club", kind: "project", goal: "A speaking club", existing: null }]);
});

test("a small idea becomes a quick job unless it already has a kind; its project is reused", () => {
  const quick = planMove({ items: [item("a", { idea: "i1", estimate: e(1) })], ideas: [{ id: "i1", title: "Fix", kind: null, project: "m1" }] });
  assert.equal(quick.projects[0].kind, "quick");
  assert.equal(quick.projects[0].existing, "m1");
  const kept = planMove({ items: [item("a", { idea: "i1", estimate: e(1) })], ideas: [{ id: "i1", title: "Fix", kind: "project" }] });
  assert.equal(kept.projects[0].kind, "project");
  // A planned idea with nothing left to move needs no project.
  assert.deepEqual(planMove({ items: [item("a")], ideas: [{ id: "i1", title: "Other" }] }).projects, []);
});

test("waits on only between items moved now, without self edges or duplicates", () => {
  const plan = planMove({
    items: [item("a"), item("b"), item("c"), item("done", { movedTo: "t9" })],
    dependencies: [
      { item: "b", dependsOn: "a" },
      { item: "b", dependsOn: "a" },
      { item: "c", dependsOn: "b" },
      { item: "c", dependsOn: "done" },
      { item: "a", dependsOn: "a" },
    ],
  });
  const waits = Object.fromEntries(plan.tasks.map((t) => [t.key, t.waitsOn]));
  assert.deepEqual(waits, { a: [], b: ["a"], c: ["b"] });
});

test("status, time, rush, link and notes carry over", () => {
  const now = new Date("2026-12-16T10:00:00Z");
  const started = new Date("2026-12-10T09:00:00Z");
  const plan = planMove({
    now,
    items: [
      item("todo"),
      item("doing", { status: "in_progress", startedAt: started, estimate: { optimistic: 4, likely: 2, pessimistic: 1 } }),
      item("done", { status: "completed", crash: { hours: 1, cost: 50 }, link: { label: "", href: "https://x.example" } }),
      item("notes", { description: "Outcome", notes: "  Decided X  " }),
    ],
  });
  const byKey = new Map(plan.tasks.map((t) => [t.key, t]));
  assert.equal(byKey.get("todo").completed, false);
  assert.equal(byKey.get("todo").startedAt, null);
  assert.equal(byKey.get("doing").startedAt.getTime(), started.getTime());
  assert.deepEqual(byKey.get("doing").estimate, { optimistic: 1, likely: 2, pessimistic: 4 });
  assert.equal(byKey.get("done").completed, true);
  assert.equal(byKey.get("done").startedAt.getTime(), now.getTime());
  assert.deepEqual(byKey.get("done").crash, { hours: 1, cost: 50 });
  assert.deepEqual(byKey.get("done").link, { label: "Open", href: "https://x.example" });
  assert.equal(byKey.get("notes").notes, "Outcome\n\nDecided X");
});

test("moving again skips what was moved: nothing is moved twice", () => {
  const plan = planMove({ items: [item("a", { movedTo: "t1" }), item("b", { movedTo: "t2" })] });
  assert.equal(plan.tasks.length, 0);
  assert.equal(plan.skipped, 2);
  const half = planMove({ items: [item("a", { movedTo: "t1" }), item("b")] });
  assert.deepEqual(half.tasks.map((t) => t.key), ["b"]);
  assert.equal(half.skipped, 1);
});
