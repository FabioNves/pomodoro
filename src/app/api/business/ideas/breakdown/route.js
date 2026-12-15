import { z } from "zod";
import { connectToDB } from "@/lib/db";
import { requireUser } from "@/lib/sessionAuth";
import { validateJsonBody } from "@/utils/apiValidation";
import { LIMITS } from "@/lib/business/phases";
import { SIGN_IN, objectId, itemTitle, assertBusiness, apiError } from "@/lib/business/server";
import { AiError, isOpenAiConfigured, suggestIdeaTasks } from "@/lib/ai/ideaBreakdown";

// POST /api/business/ideas/breakdown  { title, notes?, businessId?, existing? }
// The tasks an idea takes, with time guesses, from the AI. Nothing is
// stored: the browser shows them, the user removes what is not needed and
// saves the rest on the idea (PATCH /api/business/ideas).

function aiErrorResponse(error) {
  const status = error.code === "not_configured" ? 503 : error.code === "rate_limited" ? 429 : error.code === "timeout" ? 504 : 502;
  const message =
    error.code === "not_configured"
      ? "AI is not set up on this server."
      : error.code === "rate_limited"
        ? "The AI service is busy. Try again in a moment."
        : error.code === "timeout"
          ? "The AI service took too long. Try again."
          : "The AI could not break this idea down. Try again.";
  return Response.json({ error: message, code: error.code }, { status });
}

export async function POST(req) {
  const auth = await requireUser(req, SIGN_IN);
  if (!auth.ok) return auth.response;
  const body = await validateJsonBody(
    req,
    z.object({
      title: itemTitle,
      notes: z.string().max(LIMITS.notes).optional(),
      businessId: objectId.nullable().optional(),
      existing: z.array(z.string().trim().max(LIMITS.title)).max(LIMITS.tasksPerIdea).optional(),
    }),
  );
  if (!body.ok) return body.response;
  if (!isOpenAiConfigured()) return aiErrorResponse(new AiError("not configured", { code: "not_configured" }));

  try {
    const { title, notes = "", businessId = null, existing = [] } = body.data;
    let businessName = "";
    if (businessId) {
      await connectToDB();
      businessName = (await assertBusiness(auth.userId, businessId)).name;
    }
    const { tasks, model } = await suggestIdeaTasks({ title, notes, businessName, existing });
    if (!tasks.length) throw apiError(502, "The AI returned no tasks. Try again.");
    return Response.json({ tasks, model });
  } catch (error) {
    if (error instanceof AiError) return aiErrorResponse(error);
    if (error?.status && error.status < 600) return Response.json({ error: error.message }, { status: error.status });
    console.error("[business] idea breakdown failed", error);
    return Response.json({ error: "Something went wrong while breaking the idea down." }, { status: 500 });
  }
}
