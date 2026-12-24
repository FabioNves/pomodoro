// Movez-Studio processes as PomoDRIVE shows them (read only): the runs under way
// in the Studio organization an area is linked to (area.studioOrg), where each
// one is, and who it waits for. They come from Studio's status feed
// (orgs[].processes, see movez-studio src/app/api/v1/status/route.ts); nothing
// is stored here. Shared with the browser.
//
// A run: { id, code, process, processId, title, step, steps, stepName,
//   state: waiting|running|sent-back, waitsFor (a name), mine (waits for you),
//   health: on-time|at-risk|late, due, project: { id, name } | null, url }

const squash = (s) => String(s || "").toLowerCase().replace(/[^a-z0-9]/g, "");

/** Studio's address: the linked org's own (status feed `url`), else the dev server. */
export function studioBase(org = null) {
  try {
    if (org?.url) return new URL(org.url).origin;
  } catch {
    /* fall through */
  }
  return (process.env.NEXT_PUBLIC_STUDIO_URL || "http://localhost:3001").replace(/\/+$/, "");
}

/** The org's processes: { slug, runs, running, waitingForYou, links } or null (no org, or a feed without processes). */
export function processesOf(org = null) {
  if (!org || !Array.isArray(org.processes)) return null;
  const runs = org.processes;
  const root = `${studioBase(org)}/organization/${encodeURIComponent(org.slug || org.id)}/processes`;
  return {
    slug: org.slug,
    runs,
    running: runs.length,
    waitingForYou: runs.filter(waitsForYou).length,
    links: {
      myWork: `${root}/my-work`,
      runs: `${root}/runs`,
      run: (id) => runs.find((r) => r.id === id)?.url || `${root}/runs/${encodeURIComponent(id)}`,
    },
  };
}

/** A person's step that waits for you (not a machine running it). */
export const waitsForYou = (run) => Boolean(run?.mine) && run.state !== "running";

/** The run a project follows: the run made for that project, else one whose project has its name; or null. */
export function runOfProject(processes, project) {
  if (!processes) return null;
  const id = project?.id ? String(project.id) : "";
  const byId = id && processes.runs.find((r) => r.project?.id && String(r.project.id) === id);
  if (byId) return byId;
  const t = squash(project?.title);
  if (!t) return null;
  return processes.runs.find((r) => squash(r.project?.name) && (t.includes(squash(r.project.name)) || squash(r.project.name).includes(t))) || null;
}

/** How many steps wait for you in an area (the Timeline's area cards): its linked org in the Studio orgs. */
export function waitingForYouIn(area, studio) {
  if (!studio?.connected || !area?.studioOrg) return 0;
  const org = (studio.orgs || []).find((o) => o.id === area.studioOrg);
  return processesOf(org)?.waitingForYou || 0;
}
