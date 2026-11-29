// Saves what was shared to PomoDRIVE as notebook posts: each image or video
// becomes a post (with the shared link, if any, as its source), and a share
// with only a link becomes a link post. Browser only (uploads read Blobs).

import { notebookApi } from "@/lib/notebook/client";
import { uploadPost } from "@/lib/notebook/postUpload";
import { mediaKindOf } from "@/lib/notebook/posts";
import { sharedLinkPost } from "@/lib/notebook/share";

/** At most this many files from one share, so a big gallery pick cannot fill the quota by accident. */
export const SHARE_MAX_FILES = 10;

/**
 * @param {{ title?: string, texts?: string[], url?: string, files?: File[] }} share
 * @returns {Promise<{ saved: number, skipped: number }>}
 */
export async function saveShare({ title = "", texts = [], url = "", files = [] }) {
  const link = sharedLinkPost({ title, texts, url });
  const media = files.filter((f) => mediaKindOf(f.type));
  const skipped = files.length - media.length + Math.max(0, media.length - SHARE_MAX_FILES);
  let saved = 0;

  for (const file of media.slice(0, SHARE_MAX_FILES)) {
    // No shared title: the post is named after the file, as a dropped file is.
    const name = (link?.title || String(title || "").trim()).slice(0, 200) || undefined;
    await uploadPost(file, { fields: { ...(link || {}), title: name } });
    saved += 1;
  }
  if (!saved && link) {
    await notebookApi("/api/notebook/posts", { method: "POST", body: link });
    saved = 1;
  }
  if (!saved) throw new Error(skipped ? "Only images, videos and links can be saved to Posts." : "Nothing to save: share a link, an image or a video.");
  return { saved, skipped };
}
