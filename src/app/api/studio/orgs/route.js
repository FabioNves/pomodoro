import { requireUser } from "@/lib/sessionAuth";
import { studioOrgsFor } from "@/lib/integrations/studioOrgs";

// GET /api/studio/orgs[?fresh=1]
// The movez-studio organizations this account can open, with their profile
// (mission, vision, functions…), for the Planner's area page: { connected:
// true, orgs } or { connected: false, code, message }. Only while "Allow
// Movez Studio" is on.
export async function GET(req) {
  const auth = await requireUser(req, { feature: "planner" });
  if (!auth.ok) return auth.response;
  try {
    const fresh = new URL(req.url).searchParams.get("fresh") === "1";
    return Response.json(await studioOrgsFor(auth.userId, auth.email, { fresh }), { headers: { "cache-control": "no-store" } });
  } catch (error) {
    console.error("GET studio orgs:", error);
    return Response.json({ error: "Could not read movez-studio." }, { status: 500 });
  }
}
