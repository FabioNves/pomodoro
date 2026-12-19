// Server only. Signed links to notebook files (saved posts' media and
// images pasted into notes), for <img> and <video>, which cannot send the
// session header. Crypto only, so any server module can import it.

import crypto from "crypto";

// A URL stays identical for a day so browsers can cache the media, and keeps
// working for another day, so a page opened just before the switch does not
// break. Short, because the link itself is the credential.
const SIGN_WINDOW_S = 24 * 3600;

function mediaSignature(userId, fileId, exp) {
  return crypto
    .createHmac("sha256", process.env.JWT_SECRET || "")
    .update(`notebook-media:${userId}:${fileId}:${exp}`)
    .digest("base64url");
}

/**
 * Relative URL that streams a file without a session header, which `<img>`
 * and `<video>` cannot send. The owner is part of what is signed, so a link
 * that leaks cannot be replayed against anyone else's file, and the route
 * re-checks ownership after loading it.
 */
export function mediaUrl(userId, fileId) {
  if (!fileId) return null;
  const id = String(fileId);
  const user = String(userId);
  const exp = (Math.floor(Date.now() / 1000 / SIGN_WINDOW_S) + 2) * SIGN_WINDOW_S;
  return `/api/notebook/posts/file?id=${id}&u=${encodeURIComponent(user)}&exp=${exp}&sig=${mediaSignature(user, id, exp)}`;
}

export function verifyMediaUrl(userId, fileId, exp, sig) {
  if (!process.env.JWT_SECRET) return false;
  const expiry = Number(exp);
  if (!Number.isFinite(expiry) || expiry * 1000 < Date.now()) return false;
  const expected = Buffer.from(mediaSignature(String(userId), String(fileId), expiry));
  const given = Buffer.from(String(sig || ""));
  return expected.length === given.length && crypto.timingSafeEqual(expected, given);
}

