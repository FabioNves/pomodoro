// Opens the "Save to…" sheet from anywhere (a share, an upload, the Saved
// view): the post or bookmark is already saved; the sheet fixes its title and
// picks its playlists. `SaveToHost` (mounted once by NativeBridge in the root
// layout) listens. Browser only.

const EVENT = "pomodrive:save-to";

/**
 * @param {{ kind: "post" | "bookmark", item: object, onDone?: (item: object) => void }} request
 */
export function openSaveTo(request) {
  if (typeof window === "undefined" || !request?.item?.id) return;
  window.dispatchEvent(new CustomEvent(EVENT, { detail: request }));
}

export function onSaveTo(handler) {
  if (typeof window === "undefined") return () => {};
  const listener = (e) => handler(e.detail);
  window.addEventListener(EVENT, listener);
  return () => window.removeEventListener(EVENT, listener);
}
