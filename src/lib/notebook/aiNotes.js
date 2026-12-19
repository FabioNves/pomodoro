// AI notes (pure, browser and server): the shape of a subject's outline, how
// a reviewed outline becomes notes and tabs, and how a drafted text (limited
// Markdown from the model) becomes the editor's HTML. Nothing here calls the
// model; that is src/lib/ai/notes.js (server only).

export const AI_NOTE_LIMITS = {
  fields: 12, // top-level fields in an outline
  children: 8, // sub-fields per field
  title: 80,
  summary: 300,
  focus: 600, // the user's "what is this for" text
  instructions: 1200,
  contextChars: 6000, // existing tab text sent with a draft
  draftChars: 24000, // Markdown the model may return
};

export const OUTLINE_SHAPES = [
  { value: "notes", label: "A note per field" },
  { value: "tabs", label: "One note, a tab per field" },
];

export const DRAFT_LENGTHS = [
  { value: "short", label: "Short", words: 150 },
  { value: "medium", label: "Medium", words: 400 },
  { value: "long", label: "Long", words: 900 },
];

const oneLine = (value, max) =>
  String(value ?? "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, max);

/**
 * Clamp and tidy an outline (from the model or from the review screen):
 * { fields: [{ title, summary, children: [{ title, summary }] }] }.
 * Empty titles and duplicates (case-insensitive, per level) are dropped.
 */
export function cleanOutline(raw) {
  const seenTop = new Set();
  const fields = [];
  for (const f of Array.isArray(raw?.fields) ? raw.fields : []) {
    const title = oneLine(f?.title, AI_NOTE_LIMITS.title);
    const key = title.toLowerCase();
    if (!title || seenTop.has(key)) continue;
    seenTop.add(key);
    const seen = new Set();
    const children = [];
    for (const c of Array.isArray(f?.children) ? f.children : []) {
      const ct = oneLine(c?.title, AI_NOTE_LIMITS.title);
      const ck = ct.toLowerCase();
      if (!ct || seen.has(ck)) continue;
      seen.add(ck);
      children.push({ title: ct, summary: oneLine(c?.summary, AI_NOTE_LIMITS.summary) });
      if (children.length >= AI_NOTE_LIMITS.children) break;
    }
    fields.push({ title, summary: oneLine(f?.summary, AI_NOTE_LIMITS.summary), children });
    if (fields.length >= AI_NOTE_LIMITS.fields) break;
  }
  return { fields };
}

const escapeHtml = (text) =>
  String(text).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);

const summaryHtml = (summary) => (summary ? `<p>${escapeHtml(summary)}</p>` : "");

/**
 * The notes a reviewed outline becomes. Each note is
 * { title, subjects, tabs: [{ key, title, parentKey, content }] }; tab keys
 * are local (the route turns them into ids), parentKey null for a top tab.
 *   "notes": one note per field, its sub-fields as tabs (or one tab).
 *   "tabs":  one note named `noteTitle`, a tab per field, sub-fields as subtabs.
 */
export function outlinePlan(outline, { shape = "notes", subject, noteTitle } = {}) {
  const { fields } = cleanOutline(outline);
  const subjects = subject ? [subject] : [];
  if (!fields.length) return [];
  if (shape === "tabs") {
    const tabs = [];
    fields.forEach((f, i) => {
      const key = `f${i}`;
      tabs.push({ key, title: f.title, parentKey: null, content: summaryHtml(f.summary) });
      f.children.forEach((c, j) =>
        tabs.push({ key: `${key}c${j}`, title: c.title, parentKey: key, content: summaryHtml(c.summary) }),
      );
    });
    return [{ title: oneLine(noteTitle || subject || "Outline", AI_NOTE_LIMITS.title) || "Outline", subjects, tabs }];
  }
  return fields.map((f) => {
    const tabs = f.children.length
      ? f.children.map((c, j) => ({
          key: `c${j}`,
          title: c.title,
          parentKey: null,
          // The field's own summary heads its first tab.
          content: (j === 0 ? summaryHtml(f.summary) : "") + summaryHtml(c.summary),
        }))
      : [{ key: "c0", title: "Tab 1", parentKey: null, content: summaryHtml(f.summary) }];
    return { title: f.title, subjects, tabs };
  });
}

/* ── Markdown → note HTML ──────────────────────────────── */

const SAFE_URL = /^https?:\/\/[^\s<>"']+$/i;

function inline(text) {
  // Escape first, then add the few marks we support. Links are matched on
  // the escaped text, so their URL is checked again before use.
  let out = escapeHtml(text);
  out = out.replace(/\[([^\]]{1,200})\]\(([^)\s]{1,500})\)/g, (m, label, url) => {
    const raw = url.replace(/&amp;/g, "&");
    return SAFE_URL.test(raw) ? `<a href="${escapeHtml(raw)}">${label}</a>` : label;
  });
  out = out.replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>");
  out = out.replace(/(^|[^*])\*([^*\s][^*]*)\*/g, "$1<em>$2</em>");
  out = out.replace(/`([^`]+)`/g, "<code>$1</code>");
  return out;
}

/**
 * Limited Markdown (## headings, - and 1. lists, > quotes, **bold**, *italic*,
 * `code`, [links](https://…), --- rules, paragraphs) as the editor's HTML.
 * Every character of the text is escaped; only http(s) links survive.
 */
export function markdownToNoteHtml(markdown) {
  const lines = String(markdown || "")
    .slice(0, AI_NOTE_LIMITS.draftChars)
    .replace(/\r\n?/g, "\n")
    .split("\n");
  const out = [];
  let list = null; // { tag, items }
  let para = [];
  const flushPara = () => {
    if (para.length) out.push(`<p>${inline(para.join(" "))}</p>`);
    para = [];
  };
  const flushList = () => {
    if (list) out.push(`<${list.tag}>${list.items.map((i) => `<li>${inline(i)}</li>`).join("")}</${list.tag}>`);
    list = null;
  };
  for (const line of lines) {
    const t = line.trim();
    if (!t) {
      flushPara();
      flushList();
      continue;
    }
    const heading = /^(#{1,4})\s+(.*)$/.exec(t);
    const bullet = /^[-*•]\s+(.*)$/.exec(t);
    const numbered = /^\d+[.)]\s+(.*)$/.exec(t);
    if (heading) {
      flushPara();
      flushList();
      // A tab already has a title, so the biggest heading inside it is h2.
      const level = Math.min(4, Math.max(2, heading[1].length));
      out.push(`<h${level}>${inline(heading[2])}</h${level}>`);
    } else if (bullet || numbered) {
      flushPara();
      const tag = bullet ? "ul" : "ol";
      if (list && list.tag !== tag) flushList();
      if (!list) list = { tag, items: [] };
      list.items.push((bullet || numbered)[1]);
    } else if (/^(-{3,}|\*{3,})$/.test(t)) {
      flushPara();
      flushList();
      out.push("<hr>");
    } else if (t.startsWith(">")) {
      flushPara();
      flushList();
      out.push(`<blockquote>${inline(t.replace(/^>\s?/, ""))}</blockquote>`);
    } else {
      flushList();
      para.push(t);
    }
  }
  flushPara();
  flushList();
  return out.join("");
}

/** The links a drafted text was based on, as a list under a "Sources" heading. */
export function sourcesHtml(sources = []) {
  const items = sources.filter((s) => SAFE_URL.test(String(s?.url || "")));
  if (!items.length) return "";
  return `<h3>Sources</h3><ul>${items
    .map((s) => `<li><a href="${escapeHtml(s.url)}">${escapeHtml(oneLine(s.title || s.domain || s.url, 160))}</a></li>`)
    .join("")}</ul>`;
}
