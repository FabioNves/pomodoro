import { z } from "zod";
import mongoose from "mongoose";
import { connectToDB } from "@/lib/db";
import NotebookDocument from "@/models/NotebookDocument";
import { requireUser } from "@/lib/sessionAuth";
import { validateJsonBody } from "@/utils/apiValidation";
import { SIGN_IN, LIMITS, objectId, subjectName, run, apiError, docSummaryDto, assertFolder, deriveDocument } from "@/lib/notebook/server";
import { AI_NOTE_LIMITS, outlinePlan } from "@/lib/notebook/aiNotes";

// POST /api/notebook/documents/structure
//   { subject, shape: "notes"|"tabs", outline: { fields }, noteTitle?, folder? }
// Creates the notes of a reviewed outline (the AI outline's review screen) in
// one request: one note per field with its sub-fields as tabs, or one note
// with a tab per field and subtabs. Every note gets the subject. Like
// /api/projects/structure, it only creates what the user kept.

const item = z.object({
  title: z.string().max(AI_NOTE_LIMITS.title * 2),
  summary: z.string().max(AI_NOTE_LIMITS.summary * 2).optional(),
});

const schema = z.object({
  subject: subjectName,
  shape: z.enum(["notes", "tabs"]),
  noteTitle: z.string().trim().max(LIMITS.title).optional(),
  folder: objectId.nullable().optional(),
  outline: z.object({
    fields: z
      .array(item.extend({ children: z.array(item).max(AI_NOTE_LIMITS.children * 2).optional() }))
      .min(1)
      .max(AI_NOTE_LIMITS.fields * 2),
  }),
});

export async function POST(req) {
  const auth = await requireUser(req, SIGN_IN);
  if (!auth.ok) return auth.response;
  const body = await validateJsonBody(req, schema);
  if (!body.ok) return body.response;

  return run("POST documents/structure", async () => {
    const { subject, shape, noteTitle, outline } = body.data;
    const plan = outlinePlan(outline, { shape, subject, noteTitle });
    if (!plan.length) throw apiError(400, "The outline has no fields.");
    await connectToDB();
    const folder = await assertFolder(auth.userId, body.data.folder);

    const docs = plan.map((note) => {
      const ids = new Map(note.tabs.map((t) => [t.key, new mongoose.Types.ObjectId()]));
      const order = new Map();
      const tabs = note.tabs.slice(0, LIMITS.tabs).map((t) => {
        const parent = t.parentKey ? ids.get(t.parentKey) : null;
        const slot = String(parent || "root");
        const n = order.get(slot) || 0;
        order.set(slot, n + 1);
        return { _id: ids.get(t.key), title: t.title.slice(0, LIMITS.tabTitle), content: t.content, parent: parent ? String(parent) : null, order: n };
      });
      const doc = new NotebookDocument({
        user: auth.userId,
        title: note.title.slice(0, LIMITS.title) || "Untitled",
        folder: folder ? folder._id : null,
        subjects: note.subjects,
        tabs,
      });
      deriveDocument(doc);
      return doc;
    });
    await NotebookDocument.insertMany(docs);
    return Response.json({ documents: docs.map(docSummaryDto) }, { status: 201 });
  });
}
