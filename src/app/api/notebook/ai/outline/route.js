import { z } from "zod";
import { connectToDB } from "@/lib/db";
import NotebookDocument from "@/models/NotebookDocument";
import { requireUser } from "@/lib/sessionAuth";
import { validateJsonBody } from "@/utils/apiValidation";
import { subjectName } from "@/lib/notebook/server";
import { AI_NOTE_LIMITS } from "@/lib/notebook/aiNotes";
import { aiNotesErrorResponse, isOpenAiConfigured, outlineSubject } from "@/lib/ai/notes";
import { isMcpConfigured, researchTopic } from "@/lib/notebook/webResearch";

// POST /api/notebook/ai/outline  { subject, focus?, useWeb? }
// The fields a subject breaks into, for the review screen. Nothing is
// stored: the reviewed outline is created by /api/notebook/documents/structure.

export const maxDuration = 120;

const schema = z.object({
  subject: subjectName,
  focus: z.string().trim().max(AI_NOTE_LIMITS.focus).optional(),
  useWeb: z.boolean().optional(),
});

export async function POST(req) {
  const auth = await requireUser(req, { signInMessage: "Sign in to use AI notes.", feature: "ai_notes" });
  if (!auth.ok) return auth.response;
  const body = await validateJsonBody(req, schema);
  if (!body.ok) return body.response;
  if (!isOpenAiConfigured()) {
    return Response.json({ error: "AI is not set up on this server.", code: "not_configured" }, { status: 503 });
  }

  const { subject, focus = "", useWeb = false } = body.data;
  const deadlineAt = Date.now() + (maxDuration - 5) * 1000;
  const warnings = [];
  let material = [];

  await connectToDB();
  const existing = (
    await NotebookDocument.find({ user: auth.userId, subjects: subject }).select("title").limit(60).lean()
  ).map((d) => d.title);

  if (useWeb) {
    if (!isMcpConfigured()) {
      warnings.push("Web search is not set up on this server; the outline comes from the AI's own knowledge.");
    } else {
      try {
        const research = await researchTopic({
          queries: [`${subject} ${focus}`.trim(), `${subject} topics overview guide`],
          pages: 4,
          pageChars: 4000,
          deadlineAt: deadlineAt - 60000,
        });
        material = research.material;
        if (!material.length) warnings.push("Nothing usable was found on the web; the outline comes from the AI's own knowledge.");
      } catch (error) {
        console.error("[ai notes] outline research failed", error);
        warnings.push("Web search failed; the outline comes from the AI's own knowledge.");
      }
    }
  }

  try {
    const { outline, model } = await outlineSubject({ subject, focus, existing, material, deadlineAt });
    return Response.json({
      outline,
      sources: material.map((m) => ({ title: m.title, url: m.url, domain: m.domain })),
      warnings,
      model,
    });
  } catch (error) {
    const known = aiNotesErrorResponse(error);
    if (known) return known;
    console.error("[ai notes] outline failed", error);
    return Response.json({ error: "Could not make an outline." }, { status: 500 });
  }
}
