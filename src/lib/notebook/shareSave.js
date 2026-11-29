// Saves what was shared to PomoDRIVE as ONE notebook post: the shared link
// (if any) as its source and every shared image or video as its files, so a
// post plus its screenshots arrive together. A share with only a link
// becomes a link post. Browser only (uploads read Blobs).

import { notebookApi } from "@/lib/notebook/client";
import { uploadPostFiles } from "@/lib/notebook/postUpload";
import { mediaKindOf, mediaTypeOf } from "@/lib/notebook/posts";
import { sharedLinkPost } from "@/lib/notebook/share";
import { MAX_POST_FILES, planShare } from "@/lib/notebook/postFiles";

/** At most this many files from one share (one post's worth). */
export const SHARE_MAX_FILES = MAX_POST_FILES;

/**
 * @param {{ title?: string, texts?: string[], url?: string, files?: File[] }} share
 * @returns {Promise<{ saved: number, files: number, skipped: number, post: object }>}
 */
export async function saveShare({ title = "", texts = [], url = "", files = [] }) {
  const link = sharedLinkPost({ title, texts, url });
  const media = files.filter((f) => mediaKindOf(mediaTypeOf(f)));
  const plan = planShare({ link, media, title });
  const unsupported = files.length - media.length;
  if (!plan) throw new Error(unsupported ? "Only images, videos and links can be saved to Posts." : "Nothing to save: share a link, an image or a video.");

  // Saved at once (nothing is lost if the app is closed); the "Save to…"
  // sheet then fixes the title and picks playlists. Without a title the server
  // fills one in from the link, or the post is named after its first file.
  const { post } = plan.media.length
    ? await uploadPostFiles(plan.media, { fields: { ...plan.fields, fromShare: true } })
    : await notebookApi("/api/notebook/posts", { method: "POST", body: { ...link, fromShare: true } });
  return { saved: 1, files: plan.media.length, skipped: unsupported + plan.skipped, post };
}
