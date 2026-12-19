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
