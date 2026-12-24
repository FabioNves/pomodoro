// The movez-studio organizations a PomoDRIVE account may see (server only):
// only while the account's "Allow Movez Studio" switch is on (Settings →
// Connections). Studio is asked for the account's own email first, then for
// each extra Studio email the account listed, until one is a Studio user.

import { connectToDB } from "@/lib/db";
import StudioConnection from "@/models/StudioConnection";
import { fetchStudioFigures, fetchStudioStatus, markStudioStepDone } from "@/lib/business/studioStatus";

export const NOT_CONNECTED = {
  connected: false,
  code: "not_connected",
  message: "Turn on “Allow Movez Studio” in Settings → Connections.",
};

/** The Studio emails to try for an account: its own first, then the extra ones it listed; null when not allowed. */
async function studioEmails(userId, email) {
  await connectToDB();
  const connection = await StudioConnection.findOne({ user: String(userId) }).lean();
  if (!connection?.enabled) return null;
  return [...new Set([email, ...(connection.studioEmails || [])].map((e) => String(e || "").trim().toLowerCase()).filter(Boolean))];
}

/** One Studio org's numbers for a goal: { connected: true, figures } or { connected: false, code, message }. */
export async function studioFiguresFor(userId, email, orgId, span = {}) {
  const emails = await studioEmails(userId, email);
  if (!emails) return NOT_CONNECTED;
  let last = null;
  for (const candidate of emails) {
    last = await fetchStudioFigures(candidate, orgId, span);
    if (last.ok) return { connected: true, figures: last.figures };
    if (last.code !== "no_user" && last.code !== "no_org") break;
  }
  return { connected: false, code: last?.code || "no_user", message: last?.message || "movez-studio has no user with your email." };
}

/** { connected: true, orgs } or { connected: false, code, message }; never throws on Studio errors. */
export async function studioOrgsFor(userId, email, { fresh = false } = {}) {
  const emails = await studioEmails(userId, email);
  if (!emails) return NOT_CONNECTED;
  let last = null;
  for (const candidate of emails) {
    last = await fetchStudioStatus(candidate, { fresh });
    if (last.ok) return { connected: true, orgs: last.orgs };
    if (last.code !== "no_user") break;
  }
  return { connected: false, code: last?.code || "no_user", message: last?.message || "movez-studio has no user with your email." };
}

/**
 * Marks a process step done in movez-studio as this account (its own Studio email first, then the extra ones):
 * { ok: true, finished, next } or { ok: false, code, message }.
 */
export async function studioStepDoneFor(userId, email, runId, stepId) {
  const emails = await studioEmails(userId, email);
  if (!emails) return { ok: false, ...NOT_CONNECTED };
  let last = null;
  for (const candidate of emails) {
    last = await markStudioStepDone(candidate, runId, stepId);
    if (last.ok || (last.code !== "no_user" && last.code !== "not_yours")) return last;
  }
  return last;
}
