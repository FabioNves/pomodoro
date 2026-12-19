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

test("a business finds its movez-studio org: chosen, none, or by name", async () => {
  const { studioOrgFor, studioSummary } = await import("../src/lib/business/studio.js");
  const orgs = [
    { id: "o1", slug: "lexis-hub", name: "Lexis Hub", campaigns: [{ status: "active" }, { status: "planned" }], jobs: [{}], postsThisWeek: 3 },
    { id: "o2", slug: "dmovez", name: "D-Movez", campaigns: [], jobs: [], postsThisWeek: 0 },
  ];
  assert.equal(studioOrgFor({ name: "Lexis hub" }, orgs).id, "o1");
  assert.equal(studioOrgFor({ name: "DMovez" }, orgs).id, "o2");
  assert.equal(studioOrgFor({ name: "Lexis Hub", studioOrg: "none" }, orgs), null);
  assert.equal(studioOrgFor({ name: "PomoDRIVE", studioOrg: "o2" }, orgs).id, "o2");
  assert.equal(studioOrgFor({ name: "PomoDRIVE" }, orgs), null);
  assert.equal(studioSummary(orgs[0]), "1 campaign live · 1 job · 3 posts this week");
  assert.equal(studioSummary(orgs[1]), "");
});

test("crashing rushes the cheapest hour that moves the end, never off the critical path", async () => {
  const { crashPlan, crashRoom } = await import("../src/lib/business/engine.js");
  const e = (h) => ({ optimistic: h, likely: h, pessimistic: h });
  const input = {
    businesses: [{ id: "p", name: "P", target: "2026-12-21" }],
    items: [
      { id: "a", business: "p", title: "A", status: "not_started", estimate: e(3) },
      { id: "b", business: "p", title: "B", status: "not_started", estimate: e(4), crash: { hours: 2, cost: 100 } },
      { id: "c", business: "p", title: "C", status: "not_started", estimate: e(2), crash: { hours: 1, cost: 10 } },
      { id: "d", business: "p", title: "D", status: "not_started", estimate: e(2), crash: { hours: 1, cost: 30 } },
    ],
    dependencies: [{ item: "b", dependsOn: "a" }, { item: "c", dependsOn: "a" }, { item: "d", dependsOn: "b" }, { item: "d", dependsOn: "c" }],
    hoursPerDay: 1,
    workdays: [],
    today: "2026-12-15",
  };
  assert.equal(crashRoom(input.items[0]), null);
  assert.deepEqual(crashRoom(input.items[1]), { floor: 2, costPerHour: 50 });

  // Parallel: the path A-B-D is 9 h, the target leaves 7 h. D (30/h) then B (50/h); C has slack.
  const parallel = crashPlan({ ...input, mode: "parallel" }, "p");
  assert.equal(parallel.reached, true);
  assert.deepEqual(parallel.steps.map((s) => [s.id, s.from, s.to, s.cost]).sort(), [["b", 4, 3, 50], ["d", 2, 1, 30]]);
  assert.equal(parallel.cost, 80);
  assert.equal(parallel.before.finishDay, "2026-12-23");
  assert.equal(parallel.after.finishDay, "2026-12-21");

  // Just me: all 11 h are one person's, so C counts too.
  const solo = crashPlan({ ...input, mode: "solo" }, "p");
  assert.equal(solo.reached, true);
  assert.equal(solo.cost, 140);
  assert.equal(solo.steps.find((s) => s.id === "c").to, 1);

  // Out of reach: rushes what it can and says so.
  const far = crashPlan({ ...input, businesses: [{ id: "p", name: "P", target: "2026-12-16" }], mode: "parallel" }, "p");
  assert.equal(far.reached, false);
  assert.ok(far.steps.length > 0);
});

test("projects: quick or full by size, the step from the tasks, CPM per project", async () => {
  const { ideaKindOf, projectStepOf, planSchedule, activeIdeasOf } = await import("../src/lib/business/engine.js");
  const e = (h) => ({ optimistic: h, likely: h, pessimistic: h });
  assert.equal(ideaKindOf([{ estimate: e(1) }, { estimate: e(2) }]), "quick");
  assert.equal(ideaKindOf([{ estimate: e(3) }, { estimate: e(3) }]), "project");
  assert.equal(ideaKindOf(Array.from({ length: 6 }, () => ({ estimate: e(0.5) }))), "project");

  assert.equal(projectStepOf([]), "plan");
  assert.equal(projectStepOf([{ status: "not_started", estimate: null }]), "plan");
  assert.equal(projectStepOf([{ status: "not_started", estimate: e(2) }]), "schedule");
  assert.equal(projectStepOf([{ status: "not_started", estimate: e(2) }], "quick"), "plan");
  assert.equal(projectStepOf([{ status: "in_progress", estimate: e(2) }, { status: "not_started", estimate: null }]), "control");
  assert.equal(projectStepOf([{ status: "completed", estimate: e(2) }]), "done");

  // Quick jobs never count against the limit of active ideas.
  const ideas = [{ id: "i1", status: "planned", kind: "quick" }, { id: "i2", status: "planned", kind: "project" }];
  const open = [{ idea: "i1", status: "not_started" }, { idea: "i2", status: "not_started" }];
  assert.deepEqual(activeIdeasOf(ideas, open).map((i) => i.id), ["i2"]);

  // Two projects of one business: each has its own critical path and dates.
  const plan = planSchedule({
    businesses: [{ id: "lx", name: "Lexis Hub" }],
    projects: [{ id: "club", business: "lx", name: "Lexis Club", target: "2026-12-16" }, { id: "seo", business: "lx", name: "SEO" }],
    items: [
      { id: "a", business: "lx", project: "club", title: "A", status: "not_started", estimate: e(4) },
      { id: "b", business: "lx", project: "seo", title: "B", status: "not_started", estimate: e(8) },
      { id: "c", business: "lx", project: null, title: "Legal", status: "not_started", estimate: e(2) },
    ],
    mode: "parallel",
    hoursPerDay: 4,
    workdays: [],
    today: "2026-12-15",
  });
  const club = plan.projects.find((p) => p.id === "club");
  assert.equal(club.cpmHours, 4);
  assert.equal(club.finishDay, "2026-12-15");
  assert.equal(club.chance, 1);
  // Short projects are critical on their own path, not slack next to a long one.
  assert.equal(plan.rows.find((r) => r.id === "a").critical, true);
  assert.equal(plan.rows.find((r) => r.id === "c").project, null);
  assert.equal(plan.businesses[0].cpmHours, 8);
});

test("Business v2 topics: standing work by topic, project tasks left out", async () => {
  const { topicOf, itemsByTopic } = await import("../src/lib/business/topics.js");
  assert.equal(topicOf({ phase: "define", area: "Business identity" }), "definition");
  assert.equal(topicOf({ phase: "define", area: "Legal & admin" }), "legal");
  assert.equal(topicOf({ phase: "operate", area: "Tax filing" }), "legal");
  assert.equal(topicOf({ phase: "build", area: "Team responsibilities" }), "team");
  assert.equal(topicOf({ phase: "measure", area: "Revenue" }), "money");
  assert.equal(topicOf({ phase: "launch", area: "Marketing" }), "customers");
  assert.equal(topicOf({ phase: "improve", area: "Experiments" }), "growth");
  assert.equal(topicOf({ phase: "build", area: "Processes" }), "running");
  const groups = itemsByTopic([{ id: 1, phase: "define", area: "Goals" }, { id: 2, phase: "build", area: "Processes", project: "p1" }]);
  assert.equal(groups.get("definition").length, 1);
  assert.equal(groups.get("running").length, 0);
});
