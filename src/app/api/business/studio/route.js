import { requireUser } from "@/lib/sessionAuth";
import { SIGN_IN, run } from "@/lib/business/server";
import { studioOrgsFor } from "@/lib/integrations/studioOrgs";

// GET /api/business/studio[?fresh=1]
// The status of the user's movez-studio orgs for the Plan (read only):
// { connected: true, orgs } or { connected: false, code, message }. A hub
// that is not set up or not reachable, or an account with "Allow Movez
// Studio" off, is not an error for the Plan.
export async function GET(req) {
  const auth = await requireUser(req, SIGN_IN);
  if (!auth.ok) return auth.response;
  return run("GET studio status", async () => {
    const fresh = new URL(req.url).searchParams.get("fresh") === "1";
    return Response.json(await studioOrgsFor(auth.userId, auth.email, { fresh }), { headers: { "cache-control": "no-store" } });
  });
}
