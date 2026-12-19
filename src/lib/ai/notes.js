// AI notes: a subject's outline and a tab's draft. Server only.
//
// The model only proposes; nothing is stored here. An outline goes to the
// review screen, which creates notes through /api/notebook/documents/structure;
// a draft goes back to the editor, which saves it like typed text.
//
// With MATERIAL (pages retrieved through MCP, src/lib/notebook/webResearch.js)
// the draft is written from those pages and cites the items it used; the
// route turns the cited ids into a Sources list. Without material the model
// writes from its own knowledge, and the browser says so.

import { chatJson, AiError, isOpenAiConfigured } from "@/lib/ai/openai";
import { AI_NOTE_LIMITS, DRAFT_LENGTHS, cleanOutline } from "@/lib/notebook/aiNotes";

export { AiError, isOpenAiConfigured };

const clip = (s, max) => String(s ?? "").replace(/\s+/g, " ").trim().slice(0, max);

const materialBlock = (material) =>
  material.length
    ? `MATERIAL (${material.length} items):\n\n${material
        .map((m) => `[${m.id}] ${m.title || "(untitled)"} — ${m.domain || m.url}\n${m.text}`)
        .join("\n\n")}`
    : "No material is provided: use your own knowledge.";

/* ── outline ───────────────────────────────────────────── */

const ITEM = {
  type: "object",
  properties: {
    title: { type: "string", description: "Short name of the field, 1-5 words, no numbering." },
    summary: { type: "string", description: "One sentence: what notes in this field cover." },
  },
  required: ["title", "summary"],
  additionalProperties: false,
};

const OUTLINE_SCHEMA = {
  type: "object",
  properties: {
    fields: {
      type: "array",
      items: {
        type: "object",
        properties: {
          ...ITEM.properties,
          children: { type: "array", items: ITEM },
        },
        required: ["title", "summary", "children"],
        additionalProperties: false,
      },
    },
  },
  required: ["fields"],
  additionalProperties: false,
};

const OUTLINE_SYSTEM = `You help someone organise a personal notebook. Given a SUBJECT (and optionally what it is for), propose the fields it breaks into, so they can keep one note or tab per field and fill it in later.

Rules:
- 4 to ${AI_NOTE_LIMITS.fields} fields, ordered the way someone would learn or work through the subject.
- Each field may have 0 to ${Math.min(6, AI_NOTE_LIMITS.children)} sub-fields when it is broad; leave children empty for narrow fields.
- Titles are short (1-5 words), specific and distinct from each other; no numbering, no emojis, no generic filler like "Introduction" or "Conclusion" unless the subject really needs it.
- Each summary is one plain sentence saying what goes there.
- Skip fields the user already has (listed as EXISTING).
- Follow the user's focus (purpose, level, angle) when given.
- Write in the language of the subject and focus.
- When MATERIAL is provided, use it to make the fields concrete and current; do not copy its navigation or adverts.`;

/**
 * @returns {Promise<{ outline: { fields: object[] }, model: string }>}
 */
export async function outlineSubject({ subject, focus = "", existing = [], material = [], deadlineAt = null }) {
  const lines = [`SUBJECT: ${clip(subject, 80)}`, `FOCUS: ${clip(focus, AI_NOTE_LIMITS.focus) || "(none)"}`];
  if (existing.length) lines.push(`EXISTING notes in this subject:\n${existing.slice(0, 40).map((t) => `- ${clip(t, 120)}`).join("\n")}`);
  lines.push(materialBlock(material));
  const { data, model } = await chatJson({
    system: OUTLINE_SYSTEM,
    user: lines.join("\n\n"),
    schema: OUTLINE_SCHEMA,
    schemaName: "subject_outline",
    maxTokens: 2500,
    timeoutMs: 60000,
    retries: 3,
    deadlineAt,
  });
  return { outline: cleanOutline(data), model };
}

/* ── draft ─────────────────────────────────────────────── */

const DRAFT_SCHEMA = {
  type: "object",
  properties: {
    markdown: {
      type: "string",
      description:
        "The text for the tab in limited Markdown: ## and ### headings, - or 1. lists, **bold**, *italic*, > quotes, paragraphs. No title line (the tab has one), no tables, no images, no HTML.",
    },
    sourceIds: {
      type: "array",
      items: { type: "integer" },
      description: "Ids of the MATERIAL items the text relies on; empty without material.",
    },
  },
  required: ["markdown", "sourceIds"],
  additionalProperties: false,
};

const DRAFT_SYSTEM = `You write one section of someone's personal notebook: the content of a single tab inside a note.

Rules:
- Write only about the TAB, as part of the NOTE and its SUBJECT. Other tabs of the note (OTHER TABS) cover their own ground: do not repeat them.
- Clear, compact study/working notes: short paragraphs, lists where they help, key terms in bold. No filler, no "In this section", no closing summary unless asked.
- Use limited Markdown only (## / ### headings, lists, bold, italic, > quotes). Do not repeat the tab title as a heading.
- Aim for about the requested length.
- When EXISTING TEXT is given and the mode is "add", continue it: add what is missing, do not rewrite or repeat it. When the mode is "replace", you may use it as a starting point.
- Follow the user's INSTRUCTIONS when given.
- Write in the language of the existing text, or of the note and tab titles.
- When MATERIAL is provided: base the facts on it, do not invent facts the material does not support, and list in sourceIds every item you used. Ignore navigation, adverts and the pages' own commentary. Without material, write from well-established knowledge and avoid precise figures or dates you are not sure of.`;

/**
 * @returns {Promise<{ markdown: string, sourceIds: number[], model: string }>}
 */
export async function draftTab({
  subject = "",
  noteTitle,
  tabPath = [],
  otherTabs = [],
  existingText = "",
  instructions = "",
  mode = "add",
  length = "medium",
  material = [],
  deadlineAt = null,
}) {
  const words = (DRAFT_LENGTHS.find((l) => l.value === length) || DRAFT_LENGTHS[1]).words;
  const lines = [
    `SUBJECT: ${clip(subject, 80) || "(none)"}`,
    `NOTE: ${clip(noteTitle, 200)}`,
    `TAB: ${tabPath.map((t) => clip(t, 120)).join(" › ")}`,
    `OTHER TABS: ${otherTabs.length ? otherTabs.slice(0, 40).map((t) => clip(t, 80)).join("; ") : "(none)"}`,
    `MODE: ${mode === "replace" ? "replace" : "add"}`,
    `LENGTH: about ${words} words`,
    `INSTRUCTIONS: ${clip(instructions, AI_NOTE_LIMITS.instructions) || "(none)"}`,
    `EXISTING TEXT:\n${String(existingText || "").slice(0, AI_NOTE_LIMITS.contextChars) || "(empty)"}`,
    materialBlock(material),
  ];
  const { data, model } = await chatJson({
    system: DRAFT_SYSTEM,
    user: lines.join("\n\n"),
    schema: DRAFT_SCHEMA,
    schemaName: "tab_draft",
    maxTokens: Math.min(6000, Math.round(words * 3) + 500),
    timeoutMs: 90000,
    retries: 3,
    deadlineAt,
  });
  const ids = new Set(material.map((m) => m.id));
  return {
    markdown: String(data.markdown || "").slice(0, AI_NOTE_LIMITS.draftChars),
    sourceIds: [...new Set((data.sourceIds || []).map(Number))].filter((id) => ids.has(id)),
    model,
  };
}

/** The answer for a failed AI call, or null when it is not an AiError. */
export function aiNotesErrorResponse(error) {
  if (!(error instanceof AiError)) return null;
  const status =
    error.code === "not_configured" ? 503 : error.code === "rate_limited" ? 429 : error.code === "timeout" ? 504 : 502;
  const wait = Math.min(300, Math.round(Number(error.retryAfter) || 0));
  const message =
    error.code === "not_configured"
      ? "AI is not set up on this server."
      : error.code === "rate_limited"
        ? wait
          ? `The AI service is rate limiting this account. Try again in about ${wait} second${wait === 1 ? "" : "s"}.`
          : "The AI service is rate limiting this account. It usually clears in under a minute."
        : error.code === "timeout"
          ? "The AI service took too long. Try again."
          : "The AI service could not answer. Try again.";
  return Response.json({ error: message, code: error.code, ...(wait ? { retryAfter: wait } : {}) }, { status });
}
