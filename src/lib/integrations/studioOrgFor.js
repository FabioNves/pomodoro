// The Studio org a signed-in account names in a request, checked against the
// orgs its own Studio connection lists (server only).

import { studioOrgsFor } from "@/lib/integrations/studioOrgs";

/** { ok: true, org } or { ok: false, response } (403 not connected, 409 not shared). */
export async function sharedStudioOrg(auth, orgId) {
  const studio = await studioOrgsFor(auth.userId, auth.email);
  if (!studio.connected) {
    return { ok: false, response: Response.json({ error: studio.message, code: studio.code }, { status: 403 }) };
  }
  const org = studio.orgs.find((o) => o.id === orgId);
  if (!org) {
    return { ok: false, response: Response.json({ error: "This Studio organization isn't shared with your account.", code: "not_shared" }, { status: 409 }) };
  }
  return { ok: true, org };
}
