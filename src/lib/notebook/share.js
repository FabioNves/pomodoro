// What another app shared to PomoDRIVE (the phone's share sheet, or the
// installed web app's share target) turned into the fields of a saved post.
// Shared with the browser; no imports beyond posts.js.

import { POST_LIMITS, detectPlatform } from "./posts.js";

const URL_RE = /https?:\/\/[^\s<>"']+/i;

/** The first http(s) link in a piece of text, without trailing punctuation. */
export function firstUrl(text) {
  const match = URL_RE.exec(String(text || ""));
  return match ? match[0].replace(/[).,;!?]+$/, "") : "";
}

/**
 * `{ title, texts, url }` as shared → `{ sourceUrl, title, note, platform }`,
 * or null when there is no link (a post needs a link or a file). Apps differ: Instagram
 * and TikTok share only the link, X shares "text https://x.com/…", YouTube
 * puts the video's title in `title` and the link in the text.
 */
export function sharedLinkPost({ title = "", texts = [], url = "" } = {}) {
  const text = [...(Array.isArray(texts) ? texts : [texts]), url].filter(Boolean).join("\n").trim();
  const sourceUrl = firstUrl(url) || firstUrl(text);
  const rest = text.replace(sourceUrl, "").replace(/\s+/g, " ").trim();
  if (!sourceUrl) return null;
  const cleanTitle = String(title || "").trim();
  return {
    sourceUrl: sourceUrl.slice(0, POST_LIMITS.sourceUrl),
    title: cleanTitle.slice(0, POST_LIMITS.title),
    note: rest.slice(0, POST_LIMITS.note),
    platform: detectPlatform(sourceUrl),
  };
}
