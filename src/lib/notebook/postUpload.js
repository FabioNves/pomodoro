// Uploading a saved post from the browser: the file is sent to
// /api/notebook/posts/upload in pieces, then the post is created with the
// resulting file id. Browser only (it reads Blobs and makes thumbnails).

import { notebookApi } from "@/lib/notebook/client";
import { describeMedia } from "@/lib/notebook/media";
import { mediaKindOf, mediaTypeOf, titleFromFileName } from "@/lib/notebook/posts";

/** Sends one file in chunks and returns its id. `onProgress(0..1)`. */
export async function uploadFile(file, { name, mime, use, onProgress, signal } = {}) {
  const start = await notebookApi("/api/notebook/posts/upload", {
    method: "POST",
    body: { name: (name || file.name || "").slice(0, 255), mime: mime || file.type, size: file.size, ...(use ? { use } : {}) },
    signal,
  });
  const { fileId, chunkSize, chunkCount } = start;
  try {
    for (let n = 0; n < chunkCount; n += 1) {
      const slice = file.slice(n * chunkSize, Math.min(file.size, (n + 1) * chunkSize));
      await notebookApi(`/api/notebook/posts/upload?id=${fileId}&n=${n}`, {
        method: "PUT",
        blob: await slice.arrayBuffer(),
        signal,
      });
      onProgress?.((n + 1) / chunkCount);
    }
  } catch (error) {
    // Leave nothing half-written behind; a failed sweep is not the user's problem.
    notebookApi("/api/notebook/posts/upload", { method: "DELETE", body: { id: fileId } }).catch(() => {});
    throw error;
  }
  return fileId;
}

/**
 * Uploads one image or video and its device-made thumbnail →
 * `{ fileId, thumbId, width, height, duration }`, the entry a post's `files`
 * takes. On failure nothing is left behind.
 */
export async function uploadMedia(file, { onProgress, signal } = {}) {
  const mime = mediaTypeOf(file);
  const kind = mediaKindOf(mime);
  if (!kind) {
    throw new Error(`${file.name || "That file"} is not an image or a video.`);
  }
  const media = await describeMedia(file, kind);
  // The thumbnail is tiny next to the media, so it gets the last slice of
  // the progress bar rather than a share of it.
  const fileId = await uploadFile(file, { mime, onProgress: (p) => onProgress?.(p * (media.blob ? 0.95 : 1)), signal });
  let thumbId = null;
  if (media.blob) {
    try {
      thumbId = await uploadFile(media.blob, { name: `thumb-${file.name || "post"}.jpg`, mime: "image/jpeg", signal });
    } catch (error) {
      console.warn("[posts] thumbnail upload failed:", error?.message || error);
    }
  }
  onProgress?.(1);
  return { fileId, thumbId, width: media.width || 0, height: media.height || 0, duration: Math.round(media.duration || 0) };
}

/** Uploads several files one after the other; on a failure the ones already sent are dropped. */
async function uploadAll(files, { onProgress, signal } = {}) {
  const entries = [];
  try {
    for (let i = 0; i < files.length; i += 1) {
      entries.push(await uploadMedia(files[i], { onProgress: (p) => onProgress?.((i + p) / files.length), signal }));
    }
  } catch (error) {
    await Promise.all(entries.flatMap((e) => [discard(e.fileId), discard(e.thumbId)]));
    throw error;
  }
  return entries;
}

/**
 * Full "dropped a file" flow: work out the thumbnail, upload both files and
 * create the post.
 *
 * @param {File} file
 * @param {{ fields?: object, onProgress?: (n:number)=>void, signal?: AbortSignal }} [opts]
 * @returns {Promise<{ post: object, storage: object }>}
 */
export async function uploadPost(file, { fields = {}, onProgress, signal } = {}) {
  return uploadPostFiles([file], { fields, onProgress, signal });
}

/**
 * One post from several images/videos (a share of screenshots, a link with
 * its screenshots): every file is uploaded, then the post is created with all
 * of them, in order. `fields.title` defaults to the first file's name.
 */
export async function uploadPostFiles(files, { fields = {}, onProgress, signal } = {}) {
  const entries = await uploadAll(files, { onProgress, signal });
  try {
    return await notebookApi("/api/notebook/posts", {
      method: "POST",
      body: {
        files: entries,
        // A share with a link and no title leaves it empty: the server fills one in from the link.
        title: fields.title || (fields.fromShare && fields.sourceUrl ? "" : titleFromFileName(files[0]?.name)),
        ...(fields.fromShare ? { fromShare: true } : {}),
        note: fields.note || "",
        sourceUrl: fields.sourceUrl || "",
        ...(fields.platform ? { platform: fields.platform } : {}),
        tags: fields.tags || [],
      },
      signal,
    });
  } catch (error) {
    // The bytes are already stored and would sit against the quota until the
    // daily sweep; drop them now, since no post will ever point at them.
    await Promise.all(entries.flatMap((e) => [discard(e.fileId), discard(e.thumbId)]));
    throw error;
  }
}

/** Adds images/videos to an existing post ("Add screenshots") → `{ post, storage }`. */
export async function addFilesToPost(postId, files, { onProgress, signal } = {}) {
  const entries = await uploadAll(files, { onProgress, signal });
  try {
    return await notebookApi("/api/notebook/posts/files", { method: "POST", body: { id: postId, files: entries }, signal });
  } catch (error) {
    await Promise.all(entries.flatMap((e) => [discard(e.fileId), discard(e.thumbId)]));
    throw error;
  }
}

/** Removes file `index` from a post → `{ post, storage }`. */
export function removePostFile(postId, index) {
  return notebookApi("/api/notebook/posts/files", { method: "DELETE", body: { id: postId, index } });
}

/** Drops an upload nothing refers to. Never throws: cleanup is best effort. */
async function discard(fileId) {
  if (!fileId) return;
  try {
    await notebookApi("/api/notebook/posts/upload", { method: "DELETE", body: { id: fileId } });
  } catch {
    /* the daily sweep will get it */
  }
}
