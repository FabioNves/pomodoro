// Merging an area with a movez-studio organization: the area becomes the
// org (takes its name and studioOrg). If another area of the account already
// stands for the org (Studio made one when the org was created), everything
// in that one moves into the chosen area and it is removed. These are the
// decisions only; src/lib/integrations/studioAreas.js applies them. Shared
// with the browser (the merge dialog and the Overview use the matching);
// no imports.

/** The Planner's limit on an area's name (POST/PATCH /api/projects). */
export const AREA_NAME_MAX = 80;

const letters = (value) => String(value || "").toLowerCase().replace(/[^a-z0-9]/g, "");

/**
 * How well an area's name matches an org: 2 the same name (letters and digits,
 * any case), 1 one starts with the other ("Lexis H" ↔ "Lexis Hub", at least 3
 * letters), 0 no match. The org's slug counts as a name.
 */
export function nameMatch(areaName, org) {
  const area = letters(areaName);
  if (!area) return 0;
  const names = [org?.name, org?.slug].map(letters).filter(Boolean);
  if (names.includes(area)) return 2;
  return names.some((n) => Math.min(area.length, n.length) >= 3 && (n.startsWith(area) || area.startsWith(n))) ? 1 : 0;
}

/** Areas an org could merge with: those without a Studio org, best match first, then by name. */
export function mergeCandidates(org, areas = []) {
  return areas
    .filter((area) => !area.studioOrg)
    .map((area) => ({ area, match: nameMatch(area.name, org) }))
    .sort((a, b) => b.match - a.match || String(a.area.name).localeCompare(String(b.area.name)));
}

/** Orgs an area could merge with: the same-name-ish ones first, then by name. */
export function orgCandidates(area, orgs = []) {
  return orgs
    .map((org) => ({ org, match: nameMatch(area?.name, org) }))
    .sort((a, b) => b.match - a.match || String(a.org.name).localeCompare(String(b.org.name)));
}

/**
 * @param {{ areaId: string, areas: { id: string, name: string, studioOrg?: string|null }[], org: { id: string, name: string }, maxName?: number }} input
 *   `areas` are all the account's areas.
 * @returns {{ ok: false, status: number, error: string } | {
 *   ok: true,
 *   target: { id: string, name: string, studioOrg: string },   // the chosen area after the merge
 *   remove: { id: string, name: string } | null,              // the org's other area, emptied and removed
 *   renamedFrom: string[],                                     // area names timer sessions are filed under, now `target.name`
 * }}
 */
export function planStudioMerge({ areaId, areas = [], org, maxName = AREA_NAME_MAX }) {
  if (!org?.id) return { ok: false, status: 404, error: "This Studio organization isn't shared with your account." };
  const area = areas.find((a) => String(a.id) === String(areaId));
  if (!area) return { ok: false, status: 404, error: "Area not found." };
  if (area.studioOrg && area.studioOrg !== org.id) {
    return { ok: false, status: 409, error: `${area.name} is already connected to another Studio organization. Disconnect it first.` };
  }
  const name = String(org.name || "").trim().slice(0, maxName) || area.name;
  const other = areas.find((a) => String(a.id) !== String(area.id) && a.studioOrg === org.id) || null;
  const renamedFrom = [...new Set([area.name, other?.name].filter((n) => n && n !== name))];
  return {
    ok: true,
    target: { id: String(area.id), name, studioOrg: org.id },
    remove: other ? { id: String(other.id), name: other.name } : null,
    renamedFrom,
  };
}
