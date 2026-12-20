import test from "node:test";
import assert from "node:assert/strict";
import { nameMatch, mergeCandidates, orgCandidates, planStudioMerge } from "../src/lib/business/studioMerge.js";
import { functionsOf } from "../src/lib/business/functions.js";

const lexis = { id: "org-lx", name: "Lexis Hub", slug: "lexis" };
const areas = [
  { id: "a1", name: "Lexis H", studioOrg: null },
  { id: "a2", name: "D Movez", studioOrg: null },
  { id: "a3", name: "My Tasks", studioOrg: null },
];

test("names match by letters and by a shared start", () => {
  assert.equal(nameMatch("Lexis Hub", lexis), 2);
  assert.equal(nameMatch("lexis-hub", lexis), 2);
  assert.equal(nameMatch("Lexis H", lexis), 1);
  assert.equal(nameMatch("D Movez", { name: "D-Movez", slug: "d-movez" }), 2);
  assert.equal(nameMatch("My Tasks", lexis), 0);
  assert.equal(nameMatch("Le", lexis), 0, "too short to count");
  assert.equal(nameMatch("", lexis), 0);
});

test("candidates: unconnected areas, best match first", () => {
  const list = mergeCandidates(lexis, [...areas, { id: "a4", name: "Lexis Hub old", studioOrg: "org-x" }]);
  assert.deepEqual(list.map((c) => c.area.id), ["a1", "a2", "a3"]);
  assert.equal(list[0].match, 1);
  const orgs = orgCandidates(areas[0], [{ id: "o2", name: "Acme" }, lexis]);
  assert.equal(orgs[0].org.id, "org-lx");
});

test("merging an area with an org that has no area renames and links it", () => {
  const plan = planStudioMerge({ areaId: "a1", areas, org: lexis });
  assert.equal(plan.ok, true);
  assert.deepEqual(plan.target, { id: "a1", name: "Lexis Hub", studioOrg: "org-lx" });
  assert.equal(plan.remove, null);
  assert.deepEqual(plan.renamedFrom, ["Lexis H"]);
});

test("the org's other area (made by Studio) is emptied into the chosen one", () => {
  const withAuto = [...areas, { id: "a9", name: "Lexis Hub", studioOrg: "org-lx" }];
  const plan = planStudioMerge({ areaId: "a1", areas: withAuto, org: lexis });
  assert.equal(plan.ok, true);
  assert.deepEqual(plan.remove, { id: "a9", name: "Lexis Hub" });
  assert.deepEqual(plan.renamedFrom, ["Lexis H"], "the other area already has the new name");
});

test("merging the org's own area again only renames it", () => {
  const plan = planStudioMerge({ areaId: "a9", areas: [{ id: "a9", name: "Old name", studioOrg: "org-lx" }], org: lexis });
  assert.equal(plan.ok, true);
  assert.equal(plan.remove, null);
  assert.equal(plan.target.name, "Lexis Hub");
});

test("refusals: unknown area, area of another org, no org", () => {
  assert.equal(planStudioMerge({ areaId: "zz", areas, org: lexis }).status, 404);
  const taken = planStudioMerge({ areaId: "a1", areas: [{ id: "a1", name: "Lexis H", studioOrg: "org-other" }], org: lexis });
  assert.equal(taken.status, 409);
  assert.equal(planStudioMerge({ areaId: "a1", areas, org: null }).status, 404);
});

test("the new name is cut to the Planner's limit", () => {
  const plan = planStudioMerge({ areaId: "a1", areas, org: { id: "o", name: "x".repeat(120) } });
  assert.equal(plan.target.name.length, 80);
});

test("functions list core ones first", () => {
  assert.deepEqual(functionsOf(["people", "sales", "finance", "marketing", "nope"]).map((f) => f.id), ["marketing", "sales", "finance", "people"]);
});
