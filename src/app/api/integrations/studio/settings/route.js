import { z } from "zod";
import { connectToDB } from "@/lib/db";
import StudioConnection from "@/models/StudioConnection";
import { requireUser } from "@/lib/sessionAuth";
import { validateJsonBody, jsonError } from "@/utils/apiValidation";
import { MAX_STUDIO_EMAILS, normalizeStudioEmails } from "@/lib/integrations/studioAuth";

// GET/PUT /api/integrations/studio/settings
// Settings → Connections → Movez Studio: whether Studio may read this account's
// saved posts and Instagram bookmarks, and which other Studio emails may (the
// account's own email always counts). Studio signs in through the Movez hub,
// so there is no key to show.

const SIGN_IN = { signInMessage: "Sign in to manage connections.", feature: "notebook" };

function dto(row, email) {
  return {
    enabled: !!row?.enabled,
    email,
    studioEmails: row?.studioEmails || [],
    maxStudioEmails: MAX_STUDIO_EMAILS,
    lastReadAt: row?.lastReadAt ? new Date(row.lastReadAt).toISOString() : null,
  };
}

export async function GET(req) {
  const auth = await requireUser(req, SIGN_IN);
  if (!auth.ok) return auth.response;
  await connectToDB();
  const row = await StudioConnection.findOne({ user: auth.userId }).lean();
  return Response.json(dto(row, auth.email), { headers: { "Cache-Control": "private, no-store" } });
}

const body = z.object({
  enabled: z.boolean().optional(),
  studioEmails: z.array(z.string().max(254)).max(10).optional(),
});

export async function PUT(req) {
  const auth = await requireUser(req, SIGN_IN);
  if (!auth.ok) return auth.response;
  const parsed = await validateJsonBody(req, body);
  if (!parsed.ok) return parsed.response;
  const set = {};
  if (parsed.data.enabled !== undefined) set.enabled = parsed.data.enabled;
  if (parsed.data.studioEmails !== undefined) {
    const emails = normalizeStudioEmails(parsed.data.studioEmails, auth.email);
    if (!emails.ok) return jsonError(400, emails.error);
    set.studioEmails = emails.emails;
  }
  await connectToDB();
  const row = await StudioConnection.findOneAndUpdate({ user: auth.userId }, { $set: set }, { upsert: true, new: true }).lean();
  return Response.json(dto(row, auth.email));
}
