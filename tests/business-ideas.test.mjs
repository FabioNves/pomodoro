import test from "node:test";
import assert from "node:assert/strict";
import {
  normaliseEstimate,
  expectedHours,
  estimateSpread,
  withLikely,
  totalHours,
  formatHours,
  canStartMore,
  ideaStateOf,
  activeIdeasOf,
  cleanTaskOrder,
} from "../src/lib/business/engine.js";
import BusinessIdea from "../src/models/BusinessIdea.js";
import BusinessWorkItem from "../src/models/BusinessWorkItem.js";

test("PERT estimates: expected (a+4m+b)/6, spread (b-a)/6, guesses kept in order", () => {
  assert.equal(expectedHours({ optimistic: 2, likely: 4, pessimistic: 12 }), 5);
  assert.equal(estimateSpread({ optimistic: 2, likely: 4, pessimistic: 12 }), 1.7);
  assert.deepEqual(normaliseEstimate({ optimistic: 9, likely: 3, pessimistic: 1 }), { optimistic: 1, likely: 3, pessimistic: 9 });
  assert.deepEqual(normaliseEstimate({ likely: 2 }), { optimistic: 2, likely: 2, pessimistic: 2 });
  assert.equal(normaliseEstimate(null), null);
  assert.equal(normaliseEstimate({ likely: -1 }), null);
  assert.equal(expectedHours(null), null);
});

test("editing the likely guess keeps the range's shape", () => {
  assert.deepEqual(withLikely({ optimistic: 2, likely: 4, pessimistic: 8 }, 6), { optimistic: 3, likely: 6, pessimistic: 12 });
  assert.deepEqual(withLikely(null, 3), { optimistic: 3, likely: 3, pessimistic: 3 });
  assert.equal(withLikely({ likely: 2 }, "x"), null);
});

test("totals add expected hours and count what has no estimate", () => {
  const total = totalHours([
    { estimate: { optimistic: 1, likely: 2, pessimistic: 3 } },
    { estimate: { optimistic: 2, likely: 4, pessimistic: 12 } },
    { estimate: null },
  ]);
  assert.deepEqual(total, { expected: 7, low: 3, high: 15, missing: 1 });
  assert.equal(formatHours(0.5), "30 min");
  assert.equal(formatHours(2.25), "2.3 h");
  assert.equal(formatHours(null), "–");
});

test("work in progress stops at the limit", () => {
  assert.equal(canStartMore([{}, {}], 3), true);
  assert.equal(canStartMore([{}, {}, {}], 3), false);
});

test("idea state follows the stored status, the date and its work items", () => {
  assert.equal(ideaStateOf({ status: "inbox" }, [], "2026-12-15"), "inbox");
  assert.equal(ideaStateOf({ status: "inbox", revisitOn: "2026-12-22" }, [], "2026-12-15"), "later");
  assert.equal(ideaStateOf({ status: "inbox", revisitOn: "2026-12-15" }, [], "2026-12-15"), "inbox");
  assert.equal(ideaStateOf({ status: "dropped" }, [], "2026-12-15"), "dropped");
  assert.equal(ideaStateOf({ status: "planned" }, [{ status: "completed" }, { status: "in_progress" }]), "active");
  assert.equal(ideaStateOf({ status: "planned" }, [{ status: "completed" }]), "done");
  const ideas = [
    { id: "a", status: "planned" },
    { id: "b", status: "planned" },
    { id: "c", status: "inbox" },
  ];
  const items = [
    { idea: "a", status: "completed" },
    { idea: "b", status: "not_started" },
  ];
  assert.deepEqual(activeIdeasOf(ideas, items).map((i) => i.id), ["b"]);
});

test("task order drops bad positions, self-waits and loops", () => {
  const tasks = cleanTaskOrder([
    { title: "A", after: [1] },
    { title: "B", after: [0, 1, 7, -1, "x"] },
    { title: "C", after: [0, 1, 1] },
  ]);
  // A waits for B first, so B waiting for A would close a loop.
  assert.deepEqual(tasks.map((t) => t.after), [[1], [], [0, 1]]);
});

test("ideas and work items store estimates and validate", () => {
  const idea = new BusinessIdea({
    user: "u",
    title: "Weekly plan screen",
    tasks: [{ title: "Sketch it", phase: "build", area: "Processes", estimate: { optimistic: 1, likely: 2, pessimistic: 4 }, after: [] }],
  });
  assert.equal(idea.validateSync(), undefined);
  assert.equal(idea.status, "inbox");
  assert.equal(new BusinessIdea({ user: "u", title: "x", status: "maybe" }).validateSync()?.errors?.status?.kind, "enum");
  const item = new BusinessWorkItem({
    user: "u",
    business: "123456789012345678901234",
    phase: "123456789012345678901234",
    phaseKey: "build",
    area: "Processes",
    title: "Sketch it",
    estimate: { optimistic: 1, likely: 2, pessimistic: 4 },
  });
  assert.equal(item.validateSync(), undefined);
  assert.equal(item.idea, null);
});

test("removing a task hands its prerequisites to what waited for it", async () => {
  const { removeTask } = await import("../src/lib/business/engine.js");
  const tasks = [
    { title: "A", after: [] },
    { title: "B", after: [0] },
    { title: "C", after: [1] },
    { title: "D", after: [2, 0] },
  ];
  assert.deepEqual(removeTask(tasks, 1).map((t) => [t.title, t.after]), [["A", []], ["C", [0]], ["D", [1, 0]]]);
  assert.deepEqual(removeTask(tasks, 0).map((t) => t.after), [[], [0], [1]]);
});
