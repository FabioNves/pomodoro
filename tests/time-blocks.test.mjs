import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import mongoose from "mongoose";
import { z } from "zod";
import { blockOccursOn, timeBlockSegments, shiftBlockDate } from "../src/lib/timeBlocks.mjs";
import { timeBlockSchema, timeBlockUpdateSchema, timeBlockIdSchema } from "../src/lib/timeBlockSchema.mjs";

const id = "123456789012345678901234";
const example = { title: "Classes", location: "Campus", color: "#8b5cf6", startDate: "2026-12-03", startMinute: 540, durationMinutes: 240, repeat: "once", weekdays: [], endDate: "" };

test("one-time blocks occur only on their date and never become tasks", () => {
  assert.equal(blockOccursOn(example, "2026-12-03"), true);
  assert.equal(blockOccursOn(example, "2026-12-10"), false);
  const days = timeBlockSegments([example], "2026-11-30");
  assert.equal(days.flat().length, 1);
  assert.equal(days[3][0].start, 540);
  assert.equal(days[3][0].end, 780);
  assert.equal("completed" in days[3][0].block, false);
});

test("daily and weekday cycles respect both date boundaries and span future weeks", () => {
  const block = { ...example, repeat: "weekly", weekdays: [1, 4], endDate: "2026-12-17" };
  assert.equal(blockOccursOn(block, "2026-11-30"), false);
  assert.equal(blockOccursOn(block, "2026-12-03"), true);
  assert.equal(blockOccursOn(block, "2026-12-04"), false);
  assert.equal(blockOccursOn(block, "2026-12-07"), true);
  assert.equal(blockOccursOn(block, "2026-12-17"), true);
  assert.equal(blockOccursOn(block, "2026-12-21"), false);
  assert.equal(timeBlockSegments([block], "2026-12-07").flat().length, 2);
  assert.equal(timeBlockSegments([{ ...block, repeat: "daily" }], "2026-12-07").flat().length, 7);
});

test("overnight blocks continue across week boundaries and on the day after a cycle ends", () => {
  const block = { ...example, startDate: "2026-12-06", startMinute: 1410, durationMinutes: 120 };
  const sunday = timeBlockSegments([block], "2026-12-06")[0][0];
  const monday = timeBlockSegments([block], "2026-12-07")[0][0];
  assert.equal(sunday.start, 1410);
  assert.equal(sunday.end, 1440);
  assert.equal(monday.start, 0);
  assert.equal(monday.end, 90);
  assert.equal(monday.continued, true);
  const cycle = { ...block, repeat: "daily", endDate: block.startDate };
  assert.equal(timeBlockSegments([cycle], "2026-12-07").flat().length, 1);
});

test("recurrence uses calendar dates over DST, leap days and Sunday-start weeks", () => {
  assert.equal(shiftBlockDate("2026-10-25", 1), "2026-10-26");
  assert.equal(shiftBlockDate("2028-02-28", 1), "2028-02-29");
  const block = { ...example, startDate: "2026-10-01", repeat: "weekly", weekdays: [0] };
  const days = timeBlockSegments([block], "2026-10-25");
  assert.equal(days[0][0].start, 540);
  assert.equal(days.flat().length, 1);
});

test("overlapping contexts remain separate and leave their input data intact", () => {
  const blocks = [example, { ...example, title: "Work", startMinute: 600 }];
  const original = JSON.stringify(blocks);
  assert.equal(timeBlockSegments(blocks, example.startDate)[0].length, 2);
  assert.equal(JSON.stringify(blocks), original);
});

test("schedule validation rejects invalid dates, colors, times and empty weekly cycles", () => {
  assert.equal(timeBlockSchema.safeParse(example).success, true);
  for (const patch of [
    { title: " " }, { color: "red" }, { startDate: "2026-02-30" },
    { startMinute: 1440 }, { durationMinutes: 0 }, { durationMinutes: 1441 },
    { repeat: "weekly", weekdays: [] }, { repeat: "weekly", weekdays: [7] },
    { repeat: "daily", endDate: "2026-12-02" },
  ]) assert.equal(timeBlockSchema.safeParse({ ...example, ...patch }).success, false, JSON.stringify(patch));
});

async function routeWith(TimeBlock, identity = { userId: "owner" }) {
  const source = (await fs.readFile(new URL("../src/app/api/time-blocks/route.js", import.meta.url), "utf8"))
    .replace(/import\s+[\s\S]*?\s+from\s+["'][^"']+["'];/g, "")
    .replace(/export /g, "");
  const adapters = {
    TimeBlock, z, timeBlockSchema, timeBlockUpdateSchema, timeBlockIdSchema,
    connectToDB: async () => {},
    validateIdentityHeaders: async (_req, options) => {
      assert.equal(options.feature, "planner");
      return identity ? { ok: true, data: identity } : { ok: false, response: Response.json({}, { status: 401 }) };
    },
    validateJsonBody: async (req, schema) => {
      const result = schema.safeParse(await req.json());
      return result.success ? { ok: true, data: result.data } : { ok: false, response: Response.json({}, { status: 400 }) };
    },
    jsonError: (status, error) => Response.json({ error }, { status }),
  };
  return new Function(...Object.keys(adapters), `${source}; return { GET, POST, PATCH, DELETE };`)(...Object.values(adapters));
}
const req = (data) => new Request("https://example.test/api/time-blocks", { method: "POST", body: JSON.stringify(data) });

test("API creates, reads, edits and deletes only the current owner's time blocks", async () => {
  let stored;
  const route = await routeWith({
    create: async (data) => (stored = { _id: id, ...data }),
    find: (filter) => {
      assert.deepEqual(filter, { user: "owner" });
      return { sort: async () => [stored] };
    },
    findOneAndUpdate: async (filter, update) => {
      assert.deepEqual(filter, { _id: id, user: "owner" });
      stored = { ...stored, ...update.$set };
      return stored;
    },
    findOneAndDelete: async (filter) => {
      assert.deepEqual(filter, { _id: id, user: "owner" });
      return stored;
    },
  });
  assert.equal((await route.POST(req({ ...example, user: "someone-else" }))).status, 201);
  assert.equal(stored.user, "owner");
  assert.equal(stored.isTemporary, false);
  assert.equal((await (await route.GET(req({}))).json())[0].color, example.color);
  const updated = await route.PATCH(req({ ...example, id, repeat: "weekly", weekdays: [1, 4], color: "#10b981" }));
  assert.equal(updated.status, 200);
  assert.equal((await updated.json()).color, "#10b981");
  assert.equal((await route.DELETE(req({ id }))).status, 200);
});

test("API rejects invalid payloads, scopes guests, and rejects unauthenticated access", async () => {
  const route = await routeWith({
    create: async (data) => { assert.equal(data.sessionId, "guest"); assert.equal(data.isTemporary, true); return data; },
    findOneAndUpdate: async (filter) => { assert.equal(filter.sessionId, "guest"); return null; },
    findOneAndDelete: async (filter) => { assert.equal(filter.sessionId, "guest"); return null; },
  }, { sessionId: "guest" });
  assert.equal((await route.POST(req(example))).status, 201);
  assert.equal((await route.POST(req({ ...example, durationMinutes: -1 }))).status, 400);
  assert.equal((await route.PATCH(req({ ...example, id }))).status, 404);
  assert.equal((await route.DELETE(req({ id }))).status, 404);
  const unauthorized = await routeWith({}, null);
  for (const method of ["GET", "POST", "PATCH", "DELETE"]) assert.equal((await unauthorized[method](req(example))).status, 401);
});

test("database model preserves context fields and has no task completion state", async () => {
  const source = (await fs.readFile(new URL("../src/models/TimeBlock.js", import.meta.url), "utf8")).replace('import mongoose from "mongoose";', "").replace("export default", "return");
  const Model = new Function("mongoose", source)(mongoose);
  const block = new Model({ ...example, repeat: "weekly", weekdays: [1, 4] });
  assert.equal(block.validateSync(), undefined);
  assert.equal(block.toObject().color, example.color);
  assert.deepEqual(block.toObject().weekdays, [1, 4]);
  assert.equal("completed" in block.toObject(), false);
});
