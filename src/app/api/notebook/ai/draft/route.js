import { z } from "zod";
import { connectToDB } from "@/lib/db";
import NotebookDocument from "@/models/NotebookDocument";
import { requireUser } from "@/lib/sessionAuth";
import { validateJsonBody } from "@/utils/apiValidation";
import { objectId } from "@/lib/notebook/server";
import { htmlToText } from "@/lib/notebook/text";
import { AI_NOTE_LIMITS, DRAFT_LENGTHS, markdownToNoteHtml, sourcesHtml } from "@/lib/notebook/aiNotes";
import { aiNotesErrorResponse, draftTab, isOpenAiConfigured } from "@/lib/ai/notes";
import { isMcpConfigured, researchTopic } from "@/lib/notebook/webResearch";

// POST /api/notebook/ai/draft  { docId, tabId, instructions?, mode?, length?, useWeb?, currentText? }
// A draft for one tab of the caller's own note, as the editor's HTML. Nothing
// is stored: the editor inserts it and saves it like typed text. The note
// and its tab titles are read here; `currentText` is the tab's text as it is
// on screen (it may not be saved yet).

export const maxDuration = 180;

const schema = z.object({
  docId: objectId,
  tabId: objectId,
  instructions: z.string().trim().max(AI_NOTE_LIMITS.instructions).optional(),
  mode: z.enum(["add", "replace"]).optional(),
  length: z.enum(DRAFT_LENGTHS.map((l) => l.value)).optional(),
  useWeb: z.boolean().optional(),
  currentText: z.string().max(AI_NOTE_LIMITS.contextChars * 4).optional(),
});

/** Titles from the top tab down to this one. */
function tabPathOf(tabs, tabId) {
  const byId = new Map(tabs.map((t) => [String(t._id), t]));
  const path = [];
  let tab = byId.get(String(tabId));
  for (let i = 0; tab && i < 5; i += 1) {
    path.unshift(tab.title);
    tab = tab.parent ? byId.get(String(tab.parent)) : null;
  }
  return path;
}

export async function POST(req) {
  const auth = await requireUser(req, { signInMessage: "Sign in to use AI notes.", feature: "ai_notes" });
  if (!auth.ok) return auth.response;
  const body = await validateJsonBody(req, schema);
  if (!body.ok) return body.response;
  if (!isOpenAiConfigured()) {
    return Response.json({ error: "AI is not set up on this server.", code: "not_configured" }, { status: 503 });
  }

  const { docId, tabId, instructions = "", mode = "add", length = "medium", useWeb = false } = body.data;
  await connectToDB();
  const doc = await NotebookDocument.findOne({ _id: docId, user: auth.userId }).lean();
  if (!doc) return Response.json({ error: "Note not found" }, { status: 404 });
  const tab = (doc.tabs || []).find((t) => String(t._id) === tabId);
  if (!tab) return Response.json({ error: "Tab not found" }, { status: 404 });

  const deadlineAt = Date.now() + (maxDuration - 5) * 1000;
  const tabPath = tabPathOf(doc.tabs, tabId);
  const subject = (doc.subjects || [])[0] || "";
  const existingText = body.data.currentText ?? htmlToText(tab.content || "");
  const otherTabs = doc.tabs.filter((t) => String(t._id) !== tabId).map((t) => t.title);
  const warnings = [];
  let material = [];

  if (useWeb) {
    if (!isMcpConfigured()) {
      warnings.push("Web search is not set up on this server; the text comes from the AI's own knowledge.");
    } else {
      try {
        const topic = [subject, doc.title, ...tabPath].filter((t, i, all) => t && all.indexOf(t) === i);
        const research = await researchTopic({
          queries: [topic.join(" "), [...tabPath.slice(-1), doc.title, instructions.slice(0, 80)].filter(Boolean).join(" ")],
          pages: 5,
          pageChars: 6000,
          deadlineAt: deadlineAt - 90000,
        });
        material = research.material;
        if (!material.length) warnings.push("Nothing usable was found on the web; the text comes from the AI's own knowledge.");
      } catch (error) {
        console.error("[ai notes] draft research failed", error);
        warnings.push("Web search failed; the text comes from the AI's own knowledge.");
      }
    }
  }

  try {
    const draft = await draftTab({
      subject,
      noteTitle: doc.title,
      tabPath,
      otherTabs,
      existingText,
      instructions,
      mode,
      length,
      material,
      deadlineAt,
    });
    const used = material.filter((m) => draft.sourceIds.includes(m.id));
    const sources = used.map((m) => ({ title: m.title, url: m.url, domain: m.domain }));
    return Response.json({
      html: markdownToNoteHtml(draft.markdown) + sourcesHtml(sources),
      sources,
      searched: material.length > 0,
      warnings,
      model: draft.model,
    });
  } catch (error) {
    const known = aiNotesErrorResponse(error);
    if (known) return known;
    console.error("[ai notes] draft failed", error);
    return Response.json({ error: "Could not write the text." }, { status: 500 });
  }
}
