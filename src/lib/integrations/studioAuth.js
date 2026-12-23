// Movez Studio reading an account, decided without a database: the routes pass
// the lookups in (`authorizeStudio(header, deps)`), so the tests can too.
// No imports on purpose: tests/integrations.test.mjs loads this file directly.
//
// Studio signs a hub service token (typ "svc", 5 minutes, audience "pomodrive")
// naming the Studio user by `email`, with `scope: ["inspiration:read"]`. The
// account read is the one with that email, or one that listed it as an extra
// Studio email, and only while its "Allow Movez Studio" switch is on.

export const STUDIO_SCOPE = "inspiration:read";
/** Studio creating or linking areas for its organizations. */
export const AREAS_SCOPE = "areas:write";
/** Studio listing the projects of an organization's areas, to tie its campaigns and jobs to one. */
export const PROJECTS_SCOPE = "projects:read";
export const MAX_STUDIO_EMAILS = 3;

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function normalizeEmail(value) {
  const email = String(value || "").trim().toLowerCase();
  return EMAIL.test(email) && email.length <= 254 ? email : "";
}

/**
 * The extra Studio emails a user allows: valid, lower case, no duplicates,
 * not their own (that one always counts), at most MAX_STUDIO_EMAILS.
 * @returns {{ ok: true, emails: string[] } | { ok: false, error: string }}
 */
export function normalizeStudioEmails(list, ownEmail = "") {
  const own = normalizeEmail(ownEmail);
  const emails = [];
  for (const raw of Array.isArray(list) ? list : []) {
    if (!String(raw || "").trim()) continue;
    const email = normalizeEmail(raw);
    if (!email) return { ok: false, error: `"${String(raw).slice(0, 80)}" is not an email address.` };
    if (email !== own && !emails.includes(email)) emails.push(email);
  }
  if (emails.length > MAX_STUDIO_EMAILS) return { ok: false, error: `Allow at most ${MAX_STUDIO_EMAILS} other Studio emails.` };
  return { ok: true, emails };
}

/** lastReadAt is written at most once a minute. */
export function shouldTouch(last, now = Date.now()) {
  return !last || now - new Date(last).getTime() >= 60_000;
}

const deny = (status, code, error) => ({ ok: false, status, code, error });

/**
 * @param {string|null} header  the Authorization header
 * (third argument) scope: the token scope this route needs, "inspiration:read" by default
 * @param {{
 *   verify: (header: string|null) => Promise<object|null>,           // the verified svc payload, or null
 *   candidates: (email: string) => Promise<{ user: object, connection: object|null }[]>, // own account first
 *   planAllows: (user: object) => Promise<boolean>,
 * }} deps
 * @returns {Promise<{ ok: true, user: object, connection: object, email: string } | { ok: false, status: number, code: string, error: string }>}
 */
export async function authorizeStudio(header, deps, scope = STUDIO_SCOPE) {
  const payload = await deps.verify(header);
  const scopes = Array.isArray(payload?.scope) ? payload.scope : [];
  const email = normalizeEmail(payload?.email);
  if (!payload || !scopes.includes(scope) || !email) {
    return deny(401, "bad_token", "Movez Studio's sign-in was not accepted.");
  }
  const found = await deps.candidates(email);
  if (!found.length) return deny(404, "no_account", "No PomoDRIVE account has this Studio email.");
  const allowed = found.find((c) => c.connection?.enabled);
  if (!allowed) return deny(403, "not_allowed", "Turn on \"Allow Movez Studio\" in PomoDRIVE → Settings → Connections.");
  if (!(await deps.planAllows(allowed.user))) return deny(403, "plan", scope === STUDIO_SCOPE ? "This PomoDRIVE account's plan does not include saved posts." : "This PomoDRIVE account's plan does not include this.");
  return { ok: true, user: allowed.user, connection: allowed.connection, email };
}
