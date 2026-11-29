// A saved post's title, filled in for the user: first from what the sharing
// app sent ("Title https://…"), else from the platform's public oEmbed
// (YouTube, TikTok, X), else "@account reel" from an Instagram/TikTok link,
// else "<Platform> · <date>". Instagram pages are never fetched (that is
// scraping, and Instagram blocks it). The fetch is passed in, so the pure
// parts are tested without the network (tests/post-title.test.mjs). Called
// by the server only (the oEmbed endpoints do not allow browser CORS).

import { POST_LIMITS, detectPlatform, platformLabel } from "./posts.js";

const MAX = Math.min(POST_LIMITS.title, 120);
const URL_RE = /https?:\/\/[^\s<>"']+/gi;

const tidy = (text, max = MAX) => {
  const one = String(text || "").replace(/\s+/g, " ").trim();
  return one.length > max ? `${one.slice(0, max - 1).trimEnd()}…` : one;
};

/** Text minus links and the "shared via" noise apps add. */
export function titleFromShareText({ title = "", texts = [] } = {}) {
  if (String(title || "").trim()) return tidy(title);
  const text = (Array.isArray(texts) ? texts : [texts]).filter(Boolean).join(" ");
  const cleaned = text
    .replace(URL_RE, " ")
    .replace(/\b(check out|watch|shared (via|from)|sent from)\b.*$/i, " ")
    .replace(/[|•·–—-]+\s*$/, "")
    .trim();
  // A lone hashtag soup or a couple of characters is not a title.
  return cleaned.replace(/#\S+/g, "").trim().length >= 4 ? tidy(cleaned) : "";
}

/** "@account reel" / "@account post" from an Instagram or TikTok link, else "". */
export function accountTitle(url) {
  try {
    const u = new URL(url);
    const host = u.hostname.replace(/^www\.|^m\./, "");
    const parts = u.pathname.split("/").filter(Boolean);
    if (host.endsWith("tiktok.com")) {
      const at = parts.find((p) => p.startsWith("@"));
      return at ? `${at} video` : "";
    }
    if (host.endsWith("instagram.com")) {
      const kind = parts.find((p) => ["reel", "reels", "p", "tv", "stories"].includes(p));
      const label = kind === "p" ? "post" : kind === "stories" ? "story" : kind ? "reel" : "";
      // instagram.com/<account>/reel/<code> carries the account; /reel/<code> does not.
      const account = parts[0] && !["reel", "reels", "p", "tv", "stories"].includes(parts[0]) ? parts[0] : kind === "stories" ? parts[1] : "";
      if (account) return `@${account}${label ? ` ${label}` : ""}`;
      return label ? `Instagram ${label}` : "";
    }
    if (host.endsWith("x.com") || host.endsWith("twitter.com")) return parts[0] && parts[1] === "status" ? `@${parts[0]} on X` : "";
  } catch {
    // Not a URL.
  }
  return "";
}

/** "<Platform> · 29 Nov" for anything else. */
export function fallbackTitle(url, now = new Date()) {
  const platform = url ? detectPlatform(url) : "other";
  const date = now.toLocaleDateString("en-GB", { day: "numeric", month: "short" });
  return `${platform === "other" ? "Saved post" : platformLabel(platform)} · ${date}`;
}

const stripHtml = (html) =>
  String(html || "")
    .replace(/<br\s*\/?>/gi, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/&mdash;.*$/s, "")
    .replace(/&amp;/g, "&").replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&lt;/g, "<").replace(/&gt;/g, ">")
    .replace(/https?:\/\/\S+|pic\.twitter\.com\/\S+/g, " ");

/** The oEmbed endpoint for a link, or null when the platform has none we use. */
export function oembedUrl(url) {
  const platform = detectPlatform(url);
  const u = encodeURIComponent(url);
  if (platform === "youtube") return `https://www.youtube.com/oembed?format=json&url=${u}`;
  if (platform === "tiktok") return `https://www.tiktok.com/oembed?url=${u}`;
  if (platform === "x") return `https://publish.twitter.com/oembed?omit_script=1&dnt=true&url=${u}`;
  return null;
}

/** A title from an oEmbed answer: YouTube/TikTok `title`, X the tweet's text. */
export function titleFromOembed(url, data) {
  if (!data || typeof data !== "object") return "";
  if (detectPlatform(url) === "x") return tidy(stripHtml(data.html), 80);
  return tidy(data.title || "");
}

/**
 * The best title for a link. Never throws and never waits longer than
 * `timeoutMs`; `fetchImpl` is the global fetch on the server.
 */
export async function suggestTitle(url, { share = null, fetchImpl = globalThis.fetch, timeoutMs = 5000, now = new Date() } = {}) {
  const fromShare = share ? titleFromShareText(share) : "";
  if (fromShare) return fromShare;
  const endpoint = url ? oembedUrl(url) : null;
  if (endpoint && fetchImpl) {
    try {
      const res = await fetchImpl(endpoint, { signal: AbortSignal.timeout(timeoutMs), headers: { Accept: "application/json" }, redirect: "follow" });
      if (res?.ok) {
        const title = titleFromOembed(url, await res.json());
        if (title) return title;
      }
    } catch {
      // Slow or refused: fall through to the account or the date.
    }
  }
  return (url && accountTitle(url)) || fallbackTitle(url, now);
}
