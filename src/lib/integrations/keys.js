// Integration keys: making, hashing and reading them. Server only (node crypto);
// no models here, so the tests can import it directly.

import crypto from "crypto";

export const KEY_PREFIX = "pd_";
const KEY_BODY = 40;
const KEY_SHAPE = /^pd_[A-Za-z0-9_-]{40}$/;

/** The integrations a user can connect, with what their key may do. */
export const INTEGRATIONS = {
  "movez-studio": { name: "Movez Studio", scope: "inspiration:read" },
};

/** A new key: "pd_" + 40 URL-safe characters. */
export function generateKey() {
  let body = "";
  while (body.length < KEY_BODY) body += crypto.randomBytes(32).toString("base64url");
  return KEY_PREFIX + body.slice(0, KEY_BODY);
}

export function isKeyShape(value) {
  return KEY_SHAPE.test(String(value || ""));
}

/** What is stored instead of the key. */
export function hashKey(key) {
  return crypto.createHash("sha256").update(String(key)).digest("hex");
}

/** The part of a key shown in Settings. */
export function keyPrefix(key) {
  return String(key).slice(0, 10);
}

/** The key from an `Authorization: Bearer pd_…` header, or null. */
export function bearerKey(header) {
  const match = /^Bearer\s+(\S+)\s*$/i.exec(String(header || ""));
  return match && isKeyShape(match[1]) ? match[1] : null;
}

/** lastUsedAt is written at most once a minute. */
export function shouldTouch(lastUsedAt, now = Date.now()) {
  return !lastUsedAt || now - new Date(lastUsedAt).getTime() >= 60_000;
}
