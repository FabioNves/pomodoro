// The media files of a saved post: `post.files` (several screenshots, or the
// images of one share), with posts saved before that field read through their
// single `file`/`thumb`. Pure functions, shared by the routes, the share flow
// and the tests; no imports.

/** At most this many files in one post. */
export const MAX_POST_FILES = 12;

const idOf = (v) => (v == null ? null : String(v));

/**
 * The post's files in order: `[{ file, thumb, kind, width, height, duration }]`
 * (ids as strings). An older post with only `file` gives one entry built from
 * its top-level fields; a link post gives [].
 */
export function postFiles(post) {
  if (!post) return [];
  if (Array.isArray(post.files) && post.files.length) {
    return post.files.map((f) => ({
      file: idOf(f.file),
      thumb: idOf(f.thumb),
      kind: f.kind === "video" ? "video" : "image",
      width: f.width || 0,
      height: f.height || 0,
      duration: f.duration || 0,
    }));
  }
  if (!post.file) return [];
  return [{
    file: idOf(post.file),
    thumb: idOf(post.thumb),
    kind: post.kind === "video" ? "video" : "image",
    width: post.width || 0,
    height: post.height || 0,
    duration: post.duration || 0,
  }];
}

/** Every stored file id a post refers to (media and thumbnails). */
export function postFileIds(post) {
  const ids = new Set();
  for (const f of postFiles(post)) {
    if (f.file) ids.add(f.file);
    if (f.thumb) ids.add(f.thumb);
  }
  if (post?.file) ids.add(idOf(post.file));
  if (post?.thumb) ids.add(idOf(post.thumb));
  return [...ids];
}

/**
 * The fields to set on a post for this list of files: `files` itself plus the
 * mirror of files[0] that older code reads, and the post's kind ("link" when
 * no file is left).
 */
export function fieldsForFiles(files) {
  const first = files[0] || null;
  return {
    files,
    file: first ? first.file : null,
    thumb: first ? first.thumb || null : null,
    width: first ? first.width || 0 : 0,
    height: first ? first.height || 0 : 0,
    duration: first ? first.duration || 0 : 0,
    kind: first ? first.kind : "link",
  };
}

/**
 * How one share becomes one post: the link (if any) as its source, all its
 * media (up to MAX_POST_FILES) as its files. `link` is sharedLinkPost()'s
 * result or null; `media` the shared images/videos in order.
 * → `{ fields, media, skipped }`, or null when there is nothing to save.
 */
export function planShare({ link = null, media = [], title = "" }) {
  const kept = media.slice(0, MAX_POST_FILES);
  if (!kept.length && !link) return null;
  const fields = {
    ...(link || {}),
    title: (link?.title || String(title || "").trim()).slice(0, 200),
  };
  return { fields, media: kept, skipped: media.length - kept.length };
}
