// Which movez-studio org a business stands for, and a one-line summary of
// that org's status. Shared by the Plan and Edit business; no imports.

const normalise = (value) => String(value || "").toLowerCase().replace(/[^a-z0-9]/g, "");

/**
 * The org of a business: the one chosen (`studioOrg` = org id), none when
 * it is "none", else the org with the same name (letters and digits only).
 */
export function studioOrgFor(business, orgs = []) {
  if (!business || !Array.isArray(orgs) || !orgs.length) return null;
  if (business.studioOrg === "none") return null;
  if (business.studioOrg) return orgs.find((org) => org.id === business.studioOrg) || null;
  const name = normalise(business.name);
  return (name && orgs.find((org) => normalise(org.name) === name || normalise(org.slug) === name)) || null;
}

const count = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** "2 campaigns · 1 job running · 3 posts this week", or "" when quiet. */
export function studioSummary(org) {
  if (!org) return "";
  const live = (org.campaigns || []).filter((c) => c.status === "active").length;
  const parts = [];
  if (live) parts.push(count(live, "campaign") + " live");
  const jobs = (org.jobs || []).length;
  if (jobs) parts.push(count(jobs, "job"));
  if (org.postsThisWeek) parts.push(count(org.postsThisWeek, "post") + " this week");
  return parts.join(" · ");
}
