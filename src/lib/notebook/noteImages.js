// Images pasted into notes (pure: browser, server and tests). The picture is
// uploaded like a saved post's media (a NotebookPostFile with use "note"), and
// the note keeps only its id: <img data-nb-file="…">. The link that shows it
// is signed and expires, so the server signs a fresh one each time it sends
// the note (signNoteImages); what was saved is never trusted as a link.

export const NOTE_IMAGE_ID = /^[0-9a-f]{24}$/i;
/** The only links an image in a note may point at. */
export const NOTE_IMAGE_SRC = /^(\/api\/notebook\/posts\/file\?|blob:)/;

const IMG_TAG = /<img\b[^>]*>/gi;
const FILE_ATTR = /\sdata-nb-file\s*=\s*["']?([0-9a-f]{24})["']?/i;

/** The file ids of the images in a note's HTML, in order, without repeats. */
export function noteImageIds(html) {
  const ids = [];
  for (const tag of String(html || "").match(IMG_TAG) || []) {
    const id = tag.match(FILE_ATTR)?.[1]?.toLowerCase();
    if (id && !ids.includes(id)) ids.push(id);
  }
  return ids;
}

const escapeAttr = (value) => String(value).replace(/&/g, "&amp;").replace(/"/g, "&quot;");

/**
 * Every image tag rebuilt from its file id with a link from `sign(id)`; image
 * tags without a valid id are dropped.
 */
export function signNoteImages(html, sign) {
  if (!html || !/<img\b/i.test(html)) return html || "";
  return String(html).replace(IMG_TAG, (tag) => {
    const id = tag.match(FILE_ATTR)?.[1]?.toLowerCase();
    if (!id) return "";
    const src = sign(id);
    return src ? `<img data-nb-file="${id}" src="${escapeAttr(src)}" alt="">` : "";
  });
}
