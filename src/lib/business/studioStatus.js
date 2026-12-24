// Read-only status from movez-studio (the hub) for the Plan: the orgs the
// user can open there, with their open campaigns, running Studio jobs,
// website builds and posts scheduled this week. Server only.
//
// Configured with HUB_STATUS_URL / HUB_STATUS_API_KEY, falling back to
// NEWS_HUB_URL / NEWS_HUB_API_KEY: a key made in movez-studio Admin → News →
// App keys with "Org status" ticked (scope status:read). The hub is asked
// for the signed-in user's own email; answers are kept a minute.

import { recordExternalCall } from "@/lib/usage/track";

const base = () => (process.env.HUB_STATUS_URL || process.env.NEWS_HUB_URL || "").trim().replace(/\/+$/, "");
const key = () => (process.env.HUB_STATUS_API_KEY || process.env.NEWS_HUB_API_KEY || "").trim();
const TTL_MS = 60_000;
const cache = new Map();

export function studioStatusConfigured() {
  return Boolean(base() && key());
}

const MESSAGES = {
  auth: "movez-studio refused the key: give PomoDRIVE a key with \"Org status\" ticked.",
  no_user: "movez-studio has no user with your email.",
  timeout: "movez-studio took too long to answer.",
  connect_failed: "movez-studio could not be reached.",
  failed: "movez-studio could not send the status.",
};

/** { ok: true, orgs } or { ok: false, code, message }; never throws. */
export async function fetchStudioStatus(email, { fresh = false } = {}) {
  if (!studioStatusConfigured()) return { ok: false, code: "not_configured", message: "movez-studio is not connected." };
  const id = String(email || "").trim().toLowerCase();
  const hit = cache.get(id);
  if (!fresh && hit && Date.now() - hit.at < TTL_MS) return hit.value;
  let value;
  try {
    const res = await fetch(`${base()}/api/v1/status?email=${encodeURIComponent(id)}`, {
      headers: { Authorization: `Bearer ${key()}` },
      signal: AbortSignal.timeout(8000),
      cache: "no-store",
    });
    const json = await res.json().catch(() => null);
    recordExternalCall({ provider: "studio-status", model: "status", ok: res.ok });
    if (res.ok && Array.isArray(json?.orgs)) {
      value = { ok: true, orgs: json.orgs };
    } else {
      const code = res.status === 401 || res.status === 403 ? "auth" : json?.code === "no_user" ? "no_user" : "failed";
      value = { ok: false, code, message: MESSAGES[code] };
    }
  } catch (error) {
    recordExternalCall({ provider: "studio-status", model: "status", ok: false });
    const code = error?.name === "TimeoutError" || error?.name === "AbortError" ? "timeout" : "connect_failed";
    value = { ok: false, code, message: MESSAGES[code] };
  }
  cache.set(id, { at: Date.now(), value });
  return value;
}

const DONE_MESSAGES = {
  auth: "movez-studio refused the key: tick \u201cAllow process steps\u201d on PomoDRIVE's key (Studio → Admin → News → App keys).",
  no_user: "movez-studio has no user with your email.",
  no_run: "That run is finished or gone in movez-studio.",
  moved_on: "That step was already moved on in movez-studio.",
  not_yours: "This step waits for someone else in movez-studio.",
  timeout: "movez-studio took too long to answer.",
  connect_failed: "movez-studio could not be reached.",
  failed: "movez-studio could not mark it done.",
};

/**
 * Marks a person's process step done in movez-studio for this email (POST /api/v1/processes/done, key scope
 * processes:write): { ok: true, finished, next } or { ok: false, code, message }; never throws. Clears this email's
 * cached status, so the next read shows the run moved on.
 */
// `runId` may instead be a check's date: { orgId, processId, stepId, date } ticks
// that date's check, starting its run in Studio when it has none yet.
export async function markStudioStepDone(email, runId, stepId) {
  if (!studioStatusConfigured()) return { ok: false, code: "not_configured", message: "movez-studio is not connected." };
  const id = String(email || "").trim().toLowerCase();
  const target = runId && typeof runId === "object"
    ? { orgId: String(runId.orgId || ""), processId: String(runId.processId || ""), stepId: String(runId.stepId || ""), date: String(runId.date || "") }
    : { runId: String(runId || ""), stepId: String(stepId || "") };
  try {
    const res = await fetch(`${base()}/api/v1/processes/done`, {
      method: "POST",
      headers: { Authorization: `Bearer ${key()}`, "Content-Type": "application/json" },
      body: JSON.stringify({ email: id, ...target }),
      signal: AbortSignal.timeout(8000),
      cache: "no-store",
    });
    const json = await res.json().catch(() => null);
    recordExternalCall({ provider: "studio-status", model: "process-done", ok: res.ok });
    cache.delete(id);
    if (res.ok && json?.ok) return { ok: true, finished: !!json.finished, next: json.next || null };
    const code = res.status === 401 || (res.status === 403 && json?.code === "forbidden") ? "auth" : DONE_MESSAGES[json?.code] ? json.code : "failed";
    return { ok: false, code, message: DONE_MESSAGES[code] };
  } catch (error) {
    recordExternalCall({ provider: "studio-status", model: "process-done", ok: false });
    const code = error?.name === "TimeoutError" || error?.name === "AbortError" ? "timeout" : "connect_failed";
    return { ok: false, code, message: DONE_MESSAGES[code] };
  }
}

const FIGURES_TTL_MS = 5 * 60_000;
const figuresCache = new Map();
/**
 * One organization's numbers for a goal (movez-studio GET /api/v1/figures): its header figures and Studio's own
 * counts in the period. { ok: true, figures: [{ id, label, value, from, error? }] } or { ok: false, code, message };
 * never throws. Kept five minutes.
 */
export async function fetchStudioFigures(email, orgId, { from = "", to = "" } = {}) {
  if (!studioStatusConfigured()) return { ok: false, code: "not_configured", message: "movez-studio is not connected." };
  const id = String(email || "").trim().toLowerCase();
  const cacheKey = `${id}|${orgId}|${from}|${to}`;
  const hit = figuresCache.get(cacheKey);
  if (hit && Date.now() - hit.at < FIGURES_TTL_MS) return hit.value;
  const q = new URLSearchParams({ email: id, org: String(orgId) });
  if (from) q.set("from", from);
  if (to) q.set("to", to);
  let value;
  try {
    const res = await fetch(`${base()}/api/v1/figures?${q}`, { headers: { Authorization: `Bearer ${key()}` }, signal: AbortSignal.timeout(6000), cache: "no-store" });
    const json = await res.json().catch(() => null);
    recordExternalCall({ provider: "studio-status", model: "figures", ok: res.ok });
    if (res.ok && Array.isArray(json?.figures)) value = { ok: true, figures: json.figures };
    else {
      const code = res.status === 401 || res.status === 403 ? "auth" : json?.code === "no_user" ? "no_user" : res.status === 404 && !json ? "old_studio" : json?.code || "failed";
      value = { ok: false, code, message: code === "old_studio" ? "movez-studio can't send figures yet (update it)." : json?.error || MESSAGES[code] || MESSAGES.failed };
    }
  } catch (error) {
    recordExternalCall({ provider: "studio-status", model: "figures", ok: false });
    const code = error?.name === "TimeoutError" || error?.name === "AbortError" ? "timeout" : "connect_failed";
    value = { ok: false, code, message: MESSAGES[code] };
  }
  figuresCache.set(cacheKey, { at: Date.now(), value });
  return value;
}
