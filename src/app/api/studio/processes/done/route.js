import { requireUser } from "@/lib/sessionAuth";
import { studioStepDoneFor } from "@/lib/integrations/studioOrgs";

// POST /api/studio/processes/done { runId, stepId } or, for a repeating check
// ticked by its date (the calendar), { orgId, processId, stepId, date }
// Ticks a movez-studio process step that waits for this account (e.g. "Check
// Runs" on the dashboard or an area page): movez-studio checks that the step
// is the one under way and waits for this person. → { ok: true, finished,
// next } or { ok: false, code, message } (409 when Studio refused). Only while
// "Allow Movez Studio" is on.
export async function POST(req) {
  const auth = await requireUser(req, { feature: "planner" });
  if (!auth.ok) return auth.response;
  const body = await req.json().catch(() => ({}));
  const byDate = !body?.runId && body?.orgId && body?.processId && /^\d{4}-\d{2}-\d{2}$/.test(String(body?.date || ""));
  if ((!body?.runId && !byDate) || !body?.stepId) return Response.json({ ok: false, code: "bad_request", message: "Pass runId and stepId, or orgId, processId, stepId and date." }, { status: 400 });
  try {
    const target = byDate ? { orgId: body.orgId, processId: body.processId, stepId: body.stepId, date: body.date } : body.runId;
    const result = await studioStepDoneFor(auth.userId, auth.email, target, body.stepId);
    return Response.json(result.ok ? result : { ...result, error: result.message }, { status: result.ok ? 200 : 409, headers: { "cache-control": "no-store" } });
  } catch (error) {
    console.error("POST studio step done:", error);
    return Response.json({ ok: false, code: "failed", message: "Could not reach movez-studio." }, { status: 500 });
  }
}
