import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import { z } from "zod";
import { goalCreateSchema, goalUpdateSchema, idSchema, reviewSchema } from "../src/lib/goalSchema.mjs";
import { periodStart, periodEnd, reviewPeriods, shiftDate, reviewsOn, goalInPeriod, goalOrderAt } from "../src/lib/goals.mjs";
import { combinedWeekPlans } from "../src/lib/calendarTasks.mjs";
import WeekPlan from "../src/models/WeekPlan.js";
import Goal from "../src/models/Goal.js";
import { goalItems } from "../src/lib/goals.mjs";

const id = "123456789012345678901234";
test("goal reasons and actions round-trip as lists while preserving legacy prose", () => {
  const base = { outcome: "Stay active", cadence: "year", periodStart: "2026-01-01", deadline: "2026-12-31" };
  const parsed = goalCreateSchema.parse({ ...base, purpose: [" More energy ", "", "Sleep better"], action: "Walk daily\nStretch after work" });
  assert.deepEqual(parsed.purpose, ["More energy", "Sleep better"]);
  assert.deepEqual(parsed.action, ["Walk daily", "Stretch after work"]);
  const doc = new Goal({ ...parsed, user: "owner" });
  assert.equal(doc.validateSync(), undefined);
  assert.deepEqual(doc.toObject().purpose, parsed.purpose);
  assert.deepEqual(doc.toObject().action, parsed.action);
  const legacy = Goal.hydrate({ ...base, _id: id, user: "owner", purpose: "Energy, health and confidence", action: "Walk daily\nStretch after work" });
  assert.deepEqual(goalItems(legacy.purpose), ["Energy, health and confidence"]);
  assert.deepEqual(goalItems(legacy.action), ["Walk daily", "Stretch after work"]);
  assert.deepEqual(goalUpdateSchema.parse({ id, purpose: [], action: [] }), { id, purpose: [], action: [] });
  assert.equal(goalCreateSchema.safeParse({ ...base, purpose: Array(51).fill("Reason") }).success, false);
  assert.equal(goalCreateSchema.safeParse({ ...base, action: ["a".repeat(2500), "b".repeat(2500)] }).success, false);
});
test("weeks follow the calendar preference, including December/January", () => {
  assert.equal(periodStart("2027-01-01", "week", "monday"), "2026-12-28");
  assert.equal(periodStart("2027-01-01", "week", "sunday"), "2026-12-27");
  assert.equal(goalInPeriod({ cadence: "week", periodStart: "2027-01-01" }, "2026-12-28", "week", "monday"), true);
});
test("Sunday review plans the correct next week for either calendar preference", () => {
  assert.deepEqual(reviewPeriods("2026-12-13", "week", "monday"), { current: "2026-12-07", next: "2026-12-14" });
  assert.deepEqual(reviewPeriods("2026-12-13", "week", "sunday"), { current: "2026-12-06", next: "2026-12-13" });
});
test("month/year reviews cross boundaries and handle leap years", () => {
  assert.deepEqual(reviewPeriods("2026-12-31", "month"), { current: "2026-12-01", next: "2027-01-01" });
  assert.deepEqual(reviewPeriods("2026-12-31", "year"), { current: "2026-01-01", next: "2027-01-01" });
  assert.equal(periodEnd("2028-02-01", "month"), "2028-02-29");
  assert.deepEqual(reviewsOn("2023-12-31"), ["week", "month", "year"]);
  assert.deepEqual(reviewsOn("2026-12-07"), []);
});
test("calendar arithmetic does not lose days across DST", () => {
  const previous = process.env.TZ;
  process.env.TZ = "Europe/Berlin";
  try {
    assert.equal(shiftDate("2026-03-28", 2), "2026-03-30");
    assert.equal(periodEnd("2026-10-19", "week"), "2026-10-25");
    assert.equal(shiftDate("2026-10-25", 1), "2026-10-26");
  } finally { if (previous) process.env.TZ = previous; else delete process.env.TZ; }
});
test("reordering respects priority groups with unrelated rank numbers", () => {
  const high = { _id: "a", priority: 1, order: 9999 };
  const medium = { _id: "b", priority: 2, order: 2 };
  const low = { _id: "c", priority: 3, order: -100 };
  assert.equal(goalOrderAt([high, medium, low], medium), 1);
  assert.equal(goalOrderAt([high, medium, low], medium, true), 3);
});
test("goal validation rejects invalid dates, reversed spans and priority values", () => {
  const goal = { outcome: "Ship a project", cadence: "week", periodStart: "2026-12-07", deadline: "2026-12-13" };
  assert.equal(goalCreateSchema.safeParse(goal).success, true);
  for (const changes of [{ deadline: "2026-12-06" }, { deadline: "2026-02-30" }, { priority: 0 }, { order: Infinity }, { outcome: " " }]) assert.equal(goalCreateSchema.safeParse({ ...goal, ...changes }).success, false);
  const parsed = goalUpdateSchema.parse({ id, priority: 1, user: "someone-else" });
  assert.deepEqual(parsed, { id, priority: 1 });
});
test("reviews reject duplicate selections and invalid times", () => {
  const item = { kind: "task", id, date: "2026-12-14", startMinute: null };
  const review = { cadence: "week", date: "2026-12-13", weekStartsOn: "monday", reflection: "Good progress", completed: false, items: [item] };
  assert.equal(reviewSchema.safeParse(review).success, true);
  assert.equal(reviewSchema.safeParse({ ...review, items: [item, item] }).success, false);
  assert.equal(reviewSchema.safeParse({ ...review, items: [{ ...item, startMinute: 1440 }] }).success, false);
});

test("carried recurring occurrences remain handled when duplicate week plans merge", async () => {
  const plans = combinedWeekPlans([
    { _id: "one", weekStart: "2026-12-07", days: [{ dayOfWeek: 0, tasks: [], deferredRoutineTasks: [id] }] },
    { _id: "two", weekStart: "2026-12-07", days: [{ dayOfWeek: 0, tasks: [], deferredRoutineTasks: [id] }] },
  ]);
  assert.deepEqual(plans[0].days[0].deferredRoutineTasks, [id]);
  const source = (await fs.readFile(new URL("../src/lib/weekPlanView.js", import.meta.url), "utf8"))
    .replace(/import\s+[\s\S]*?\s+from\s+["'][^"']+["'];/g, "")
    .replace(/export \{ routineFrequencies \};/, "").replace(/export /g, "");
  const handled = new Function(`${source}; return occurrencesHandled;`)()(plans[0].days);
  assert.equal(handled.has(`${id}:0`), true);
  assert.equal(handled.has(`${id}:1`), false);
});

async function loadRoute(path, deps) {
  const source = (await fs.readFile(new URL(path, import.meta.url), "utf8"))
    .replace(/^import[\s\S]*?from ["'][^"']+["'];\s*/gm, "")
    .replace(/export /g, "");
  return new Function(...Object.keys(deps), `${source}; return { GET, ${path.includes("planning-reviews") ? "PUT" : "POST, PATCH, DELETE"} };`)(...Object.values(deps));
}
const jsonError = (status, error) => Response.json({ error }, { status });
const validateJsonBody = async (req, schema) => {
  const parsed = schema.safeParse(await req.json());
  return parsed.success ? { ok: true, data: parsed.data } : { ok: false, response: jsonError(400, "Invalid request") };
};
const request = (body) => new Request("https://example.test/api/goals", { method: "POST", body: JSON.stringify(body) });
test("goal API rejects unsigned callers and scopes changes to verified owner", async () => {
  let signedIn = false;
  const filters = [];
  const route = await loadRoute("../src/app/api/goals/route.js", {
    requireUser: async () => signedIn ? { ok: true, userId: "verified-owner" } : { ok: false, response: jsonError(401, "Sign in") },
    connectToDB: async () => {}, z, goalCreateSchema, goalUpdateSchema, idSchema, validateJsonBody, jsonError,
    Goal: { findOne: async (filter) => { filters.push(filter); return null; } },
  });
  assert.equal((await route.PATCH(request({ id, completed: true }))).status, 401);
  signedIn = true;
  assert.equal((await route.PATCH(request({ id, user: "forged-owner", completed: true }))).status, 404);
  assert.deepEqual(filters, [{ _id: id, user: "verified-owner" }]);
});
test("review API validates cadence dates and period bounds before making changes", async () => {
  let transactions = 0;
  const route = await loadRoute("../src/app/api/planning-reviews/route.js", {
    requireUser: async () => ({ ok: true, userId: "owner" }), connectToDB: async () => {},
    mongoose: { connection: { transaction: async () => { transactions++; } } },
    Goal: {}, Task: {}, WeekPlan: {}, PlanningReview: {}, reviewSchema, periodStart, periodEnd, reviewPeriods, shiftDate, reviewsOn, validateJsonBody, jsonError,
  });
  const review = { cadence: "week", date: "2026-12-13", weekStartsOn: "monday", reflection: "", completed: true, items: [] };
  assert.equal((await route.PUT(request({ ...review, date: "2026-12-12" }))).status, 400);
  assert.equal((await route.PUT(request({ ...review, items: [{ kind: "task", id, date: "2026-12-21", startMinute: null }] }))).status, 400);
  assert.equal(transactions, 0);
});
test("saving a review draft preserves task dates; completion saves timing and priorities", async () => {
  const writes = [], filters = [];
  const task = { save: async () => writes.push({ date: task.scheduledDate, time: task.startMinute, order: task.order }) };
  const plan = { weekStart: "2026-12-14", days: [] };
  const route = await loadRoute("../src/app/api/planning-reviews/route.js", {
    requireUser: async () => ({ ok: true, userId: "owner" }), connectToDB: async () => {},
    mongoose: { connection: { transaction: async (fn) => fn({}) } }, Goal: {},
    Task: { findOne: (filter) => { filters.push(filter); return { session: async () => task }; } },
    WeekPlan: { find: () => ({ session: async () => [plan] }) },
    PlanningReview: { findOneAndUpdate: async (filter, update) => ({ ...filter, ...update.$set }) },
    reviewSchema, periodStart, periodEnd, reviewPeriods, shiftDate, reviewsOn, validateJsonBody, jsonError,
  });
  const review = { cadence: "week", date: "2026-12-13", weekStartsOn: "monday", reflection: "Learned a lot", completed: false, items: [{ kind: "task", id, date: "2026-12-15", startMinute: 570 }] };
  assert.equal((await route.PUT(request(review))).status, 200);
  assert.equal(writes.length, 0);
  assert.equal((await route.PUT(request({ ...review, completed: true }))).status, 200);
  assert.deepEqual(writes, [{ date: new Date("2026-12-15T00:00:00Z"), time: 570, order: 0 }]);
  assert.ok(filters.every((f) => f.user === "owner" && f._id === id));
});

test("review carries a calendar occurrence across weeks once, preserving its id and suppressing regeneration", async () => {
  const plans = [];
  class TestPlan extends WeekPlan {
    static find(filter) { assert.equal(filter.user, "owner"); return { session: async () => [...plans] }; }
    async save() { if (!plans.includes(this)) plans.push(this); return this; }
  }
  const source = new TestPlan({ user: "owner", name: "Current", weekStart: "2026-12-07" });
  source.days[2].tasks.push({ _id: id, taskName: "Read", routineTask: "aaaaaaaaaaaaaaaaaaaaaaaa", originDay: 0 });
  plans.push(source);
  const route = await loadRoute("../src/app/api/planning-reviews/route.js", {
    requireUser: async () => ({ ok: true, userId: "owner" }), connectToDB: async () => {},
    mongoose: { connection: { transaction: async (fn) => fn({}) } }, Goal: {}, Task: {}, WeekPlan: TestPlan,
    PlanningReview: { findOneAndUpdate: async (filter, update) => ({ ...filter, ...update.$set }) },
    reviewSchema, periodStart, periodEnd, reviewPeriods, shiftDate, reviewsOn, validateJsonBody, jsonError,
  });
  const review = { cadence: "week", date: "2026-12-13", weekStartsOn: "monday", reflection: "", completed: true, items: [{ kind: "weekTask", id, date: "2026-12-16", startMinute: 600 }] };
  assert.equal((await route.PUT(request(review))).status, 200);
  assert.equal(source.days[2].tasks.length, 0);
  assert.deepEqual(source.days[0].deferredRoutineTasks.map(String), ["aaaaaaaaaaaaaaaaaaaaaaaa"]);
  const target = plans.find((p) => p.weekStart === "2026-12-14");
  assert.equal(String(target.days[2].tasks[0]._id), id);
  assert.equal(target.days[2].tasks[0].routineTask, null);
  assert.equal(target.days[2].tasks[0].startMinute, 600);
  assert.equal((await route.PUT(request(review))).status, 200);
  assert.equal(target.days[2].tasks.length, 1);
  assert.equal(plans.length, 2);
});
