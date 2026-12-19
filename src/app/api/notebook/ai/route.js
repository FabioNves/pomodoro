import { requireUser } from "@/lib/sessionAuth";
import { isOpenAiConfigured } from "@/lib/ai/notes";
import { isMcpConfigured } from "@/lib/notebook/webResearch";

// GET /api/notebook/ai — what AI notes can do on this server: { ai, web }.
export async function GET(req) {
  const auth = await requireUser(req, { signInMessage: "Sign in to use AI notes.", feature: "ai_notes" });
  if (!auth.ok) return auth.response;
  return Response.json({ ai: isOpenAiConfigured(), web: isOpenAiConfigured() && isMcpConfigured() });
}
