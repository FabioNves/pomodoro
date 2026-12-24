import test from "node:test";
import assert from "node:assert/strict";
import { checkOccurrences, checksOf, doneTarget, fallsOn, localStart, minutesOfStepTime, nextOccurrences, repeatWords, runOfCheck } from "../src/lib/business/studioChecks.js";

const check = (o) => ({ processId: "lexis-daily-stories", code: "MKT-04", process: "Daily news stories", stepId: "check", stepName: "Check Runs", time: "15 min",
  repeat: { every: "week", day: 1, time: "09:30", timezone: "Europe/Berlin" }, words: "Every Monday at 09:30", who: ["You"], mine: true, nobody: false, where: null, url: "https://s/x", ...o });
const org = (o) => ({ id: "o1", name: "Lexis Hub", slug: "lexis-hub", checks: [check()], processes: [], ...o });

test("the rule falls on the same days as Studio's", () => {
  const r = { every: "week", day: 1, time: "09:30" };
  assert.equal(fallsOn(r, "2026-12-28"), true); // a Monday
  assert.equal(fallsOn(r, "2026-12-29"), false);
  assert.equal(fallsOn({ every: "2weeks", day: 1, time: "09:30", from: "2026-12-28" }, "2027-01-04"), false);
  assert.equal(fallsOn({ every: "2weeks", day: 1, time: "09:30", from: "2026-12-28" }, "2027-01-11"), true);
  assert.equal(fallsOn({ every: "month", day: 15, time: "09:30" }, "2027-01-15"), true);
  assert.equal(repeatWords({ every: "2weeks", day: 1, time: "09:30" }), "Every other Monday at 09:30");
});

test("Studio's time is turned into this device's time", () => {
  const { at } = localStart("2026-12-28", "09:30", "Europe/Berlin");
  assert.equal(at.toISOString(), "2026-12-28T08:30:00.000Z", "09:30 in Berlin is 08:30 UTC in winter");
  assert.equal(localStart("2027-07-05", "09:30", "Europe/Berlin").at.toISOString(), "2027-07-05T07:30:00.000Z", "and 07:30 UTC in summer");
});

test("a step's time becomes the block's length", () => {
  assert.equal(minutesOfStepTime("15 min"), 15);
  assert.equal(minutesOfStepTime("1 h"), 60);
  assert.equal(minutesOfStepTime(""), 30);
});

test("only your checks (Studio gives a role nobody has to the admins)", () => {
  const o = org({ checks: [check(), check({ stepId: "b", mine: false })] });
  assert.deepEqual(checksOf([o]).map((x) => x.check.stepId), ["check"]);
  assert.equal(checksOf([o], { orgId: "o2" }).length, 0);
});

test("dates in a week, with the run of that day", () => {
  const run = { id: "r1", processId: "lexis-daily-stories", check: true, stepId: "check", title: "Check · Daily news stories · 2026-12-28", mine: true, state: "waiting" };
  const list = checksOf([org({ processes: [run] })]);
  const occ = checkOccurrences(list, "2026-12-28", "2027-01-10", "2026-12-28");
  assert.deepEqual(occ.map((o) => o.studioDate), ["2026-12-28", "2027-01-04"]);
  assert.equal(occ[0].run?.id, "r1", "today's run is there");
  assert.equal(occ[1].run, null, "next week's isn't yet");
  assert.equal(occ[0].duration, 15);
  assert.equal(runOfCheck(org({ processes: [run] }), check(), "2026-12-21", "2026-12-28")?.id, "r1", "a late open check counts for a past date");
  const next = nextOccurrences(list, "2026-12-29");
  assert.equal(next.length, 1, "one next date per check");
  assert.equal(next[0].date, "2027-01-04");
  assert.equal(next[0].open?.id, "r1", "with last Monday's check still open");
});

test("Done: the run's step when there is one, else the check's date; done dates are ticked", () => {
  const run = { id: "r1", processId: "lexis-daily-stories", check: true, stepId: "check", title: "Check · Daily news stories · 2026-12-28", mine: true, state: "waiting" };
  const list = checksOf([org({ processes: [run], checks: [check({ done: ["2026-12-21"] })] })]);
  const occ = checkOccurrences(list, "2026-12-21", "2027-01-04", "2026-12-28");
  assert.equal(occ[0].done, true, "last Monday is done");
  assert.equal(occ[0].run, null, "and has no run to tick");
  assert.deepEqual(doneTarget(occ[1]), { runId: "r1", stepId: "check" }, "today: its run");
  assert.deepEqual(doneTarget(occ[2]), { orgId: "o1", processId: "lexis-daily-stories", stepId: "check", date: "2027-01-04" }, "next week: by date");
  const early = checksOf([org({ checks: [check({ done: ["2027-01-04"] })] })]);
  assert.equal(nextOccurrences(early, "2026-12-29")[0].date, "2027-01-11", "a date ticked early isn't next");
});
