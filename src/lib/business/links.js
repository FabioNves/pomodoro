// Links from Operations out to where the work happens (movez-studio, the
// Lexis admin, any site) or to another page of this app. Shared by the API
// (validation) and the browser (labels); no imports on purpose.

/** A web address (http/https) or a path on this site; never javascript: or //host. */
export function isSafeHref(href) {
  const value = String(href || "").trim();
  if (!value || /\s/.test(value)) return false;
  if (value.startsWith("/")) return !value.startsWith("//") && !value.includes("\\");
  try {
    const url = new URL(value);
    return (url.protocol === "https:" || url.protocol === "http:") && !!url.hostname;
  } catch {
    return false;
  }
}

/** Whether the link leaves this app (opened in a new tab). */
export function isExternalHref(href) {
  return /^https?:\/\//i.test(String(href || ""));
}

/** A short name for a link with no label: the site's host, or "Open". */
export function linkLabel(href) {
  if (!isExternalHref(href)) return "Open";
  try {
    return new URL(href).hostname.replace(/^www\./, "");
  } catch {
    return "Open";
  }
}
