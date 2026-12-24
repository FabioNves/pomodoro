import test from "node:test";
import assert from "node:assert/strict";
import { processesOf, runOfProject, studioBase, waitingForYouIn, waitsForYou } from "../src/lib/business/studioProcesses.js";

const run = (o) => ({ id: "r1", code: "DEL-07", title: "German A2 · chapter 14", step: 3, steps: 3, stepName: "Review and approve", state: "waiting", waitsFor: "Rui", mine: false, health: "on-time", project: null, ...o });
const org = { id: "o1", slug: "lexis-hub", url: "https://studio.example.com/organization/o1", processes: [
  run({ id: "a", mine: true, project: { id: "p1", name: "Grammar A2" }, url: "https://studio.example.com/organization/lexis-hub/processes/runs/a" }),
  run({ id: "b", state: "running", mine: true }),
  run({ id: "c", project: { id: "p9", name: "Lexis social" } }),
] };

test("links point at the org's Studio, else the dev server", () => {
  assert.equal(studioBase(), "http://localhost:3001");
  assert.equal(studioBase({ url: "https://studio.example.com/organization/abc" }), "https://studio.example.com");
  const p = processesOf(org);
  assert.equal(p.links.run("a"), "https://studio.example.com/organization/lexis-hub/processes/runs/a", "the feed's own url");
  assert.equal(p.links.run("zz"), "https://studio.example.com/organization/lexis-hub/processes/runs/zz");
  assert.equal(p.links.myWork, "https://studio.example.com/organization/lexis-hub/processes/my-work");
});

test("counts: a running machine step never waits for you", () => {
  const p = processesOf(org);
  assert.equal(p.running, 3);
  assert.equal(p.waitingForYou, 1);
  assert.equal(waitsForYou(org.processes[1]), false);
  assert.equal(processesOf(null), null);
  assert.equal(processesOf({ id: "x" }), null, "an older feed without processes");
});

test("the run a project follows: by id, then by name", () => {
  const p = processesOf(org);
  assert.equal(runOfProject(p, { id: "p1", title: "Anything" })?.id, "a");
  assert.equal(runOfProject(p, { id: "nope", title: "Lexis social" })?.id, "c");
  assert.equal(runOfProject(p, { id: "nope", title: "Something else" }), null);
});

test("area cards count through the area's linked org", () => {
  const studio = { connected: true, orgs: [org] };
  assert.equal(waitingForYouIn({ studioOrg: "o1" }, studio), 1);
  assert.equal(waitingForYouIn({ studioOrg: null }, studio), 0);
  assert.equal(waitingForYouIn({ studioOrg: "o1" }, { connected: false }), 0);
});
