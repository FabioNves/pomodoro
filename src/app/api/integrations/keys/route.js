import { z } from "zod";
import { connectToDB } from "@/lib/db";
import IntegrationKey from "@/models/IntegrationKey";
import { requireUser } from "@/lib/sessionAuth";
import { validateJsonBody, validateSearchParams, jsonError } from "@/utils/apiValidation";
import { INTEGRATIONS, generateKey, hashKey, keyPrefix } from "@/lib/integrations/keys";
import { keyDto } from "@/lib/integrations/server";

// Keys other apps use to read this account (Settings → Connections).
// GET    ?integration=movez-studio  → { key: { prefix, createdAt, lastUsedAt } | null }
// POST   { integration }            → { key, secret }  (the secret is shown once; the old key is revoked)
// DELETE { integration }            → { key: null }
// The integration's data is the notebook's, so the notebook feature gates it.

const integration = z.enum(Object.keys(INTEGRATIONS));
const AUTH = { signInMessage: "Sign in to manage connections.", feature: "notebook" };

const active = (userId, name) => IntegrationKey.findOne({ user: userId, integration: name, revokedAt: null });

export async function GET(req) {
  const auth = await requireUser(req, AUTH);
  if (!auth.ok) return auth.response;
  const query = validateSearchParams(req, z.object({ integration }));
  if (!query.ok) return query.response;
  await connectToDB();
  return Response.json({ key: keyDto(await active(auth.userId, query.data.integration)) });
}

export async function POST(req) {
  const auth = await requireUser(req, AUTH);
  if (!auth.ok) return auth.response;
  const body = await validateJsonBody(req, z.object({ integration }));
  if (!body.ok) return body.response;
  try {
    await connectToDB();
    const name = body.data.integration;
    await IntegrationKey.updateMany({ user: auth.userId, integration: name, revokedAt: null }, { $set: { revokedAt: new Date() } });
    const secret = generateKey();
    const record = await IntegrationKey.create({
      user: auth.userId,
      integration: name,
      name: INTEGRATIONS[name].name,
      scope: INTEGRATIONS[name].scope,
      hash: hashKey(secret),
      prefix: keyPrefix(secret),
    });
    return Response.json({ key: keyDto(record), secret }, { status: 201 });
  } catch (error) {
    console.error("[integrations] could not create a key", error);
    return jsonError(500, "Could not create the key.");
  }
}

export async function DELETE(req) {
  const auth = await requireUser(req, AUTH);
  if (!auth.ok) return auth.response;
  const body = await validateJsonBody(req, z.object({ integration }));
  if (!body.ok) return body.response;
  await connectToDB();
  await IntegrationKey.updateMany({ user: auth.userId, integration: body.data.integration, revokedAt: null }, { $set: { revokedAt: new Date() } });
  return Response.json({ key: null });
}
