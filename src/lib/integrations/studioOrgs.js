// The movez-studio organizations a PomoDRIVE account may see (server only):
// only while the account's "Allow Movez Studio" switch is on (Settings →
// Connections). Studio is asked for the account's own email first, then for
// each extra Studio email the account listed, until one is a Studio user.

import { connectToDB } from "@/lib/db";
import StudioConnection from "@/models/StudioConnection";
import { fetchStudioStatus } from "@/lib/business/studioStatus";

export const NOT_CONNECTED = {
  connected: false,
  code: "not_connected",
  message: "Turn on “Allow Movez Studio” in Settings → Connections.",
};

/** { connected: true, orgs } or { connected: false, code, message }; never throws on Studio errors. */
export async function studioOrgsFor(userId, email, { fresh = false } = {}) {
  await connectToDB();
  const connection = await StudioConnection.findOne({ user: String(userId) }).lean();
  if (!connection?.enabled) return NOT_CONNECTED;
  const emails = [...new Set([email, ...(connection.studioEmails || [])].map((e) => String(e || "").trim().toLowerCase()).filter(Boolean))];
  let last = null;
  for (const candidate of emails) {
    last = await fetchStudioStatus(candidate, { fresh });
    if (last.ok) return { connected: true, orgs: last.orgs };
    if (last.code !== "no_user") break;
  }
  return { connected: false, code: last?.code || "no_user", message: last?.message || "movez-studio has no user with your email." };
}
