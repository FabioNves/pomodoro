import { test } from "node:test";
import assert from "node:assert/strict";
import { cleanOutline, outlinePlan, markdownToNoteHtml, sourcesHtml, AI_NOTE_LIMITS } from "../src/lib/notebook/aiNotes.js";

test("cleanOutline trims, drops empty and duplicate titles, clamps counts", () => {
  const raw = {
    fields: [
      { title: "  Grammar  ", summary: "Rules", children: [{ title: "Cases" }, { title: "cases" }, { title: " " }] },
      { title: "grammar", summary: "dupe" },
      { title: "" },
      ...Array.from({ length: 20 }, (_, i) => ({ title: `F${i}` })),
    ],
  };
  const { fields } = cleanOutline(raw);
  assert.equal(fields[0].title, "Grammar");
  assert.deepEqual(fields[0].children, [{ title: "Cases", summary: "" }]);
  assert.equal(fields.length, AI_NOTE_LIMITS.fields);
  assert.equal(cleanOutline(null).fields.length, 0);
});

test("outlinePlan 'notes': a note per field, sub-fields as tabs, subject on each", () => {
  const plan = outlinePlan(
    { fields: [{ title: "A", summary: "About A", children: [{ title: "A1", summary: "x" }, { title: "A2" }] }, { title: "B" }] },
    { shape: "notes", subject: "Study" },
  );
  assert.equal(plan.length, 2);
  assert.deepEqual(plan[0].subjects, ["Study"]);
  assert.deepEqual(plan[0].tabs.map((t) => t.title), ["A1", "A2"]);
  assert.equal(plan[0].tabs[0].content, "<p>About A</p><p>x</p>");
  assert.deepEqual(plan[1].tabs.map((t) => t.title), ["Tab 1"]);
});

test("outlinePlan 'tabs': one note, fields as tabs, sub-fields as subtabs", () => {
  const [note] = outlinePlan({ fields: [{ title: "A", children: [{ title: "A1" }] }, { title: "B" }] }, { shape: "tabs", subject: "Study" });
  assert.equal(note.title, "Study");
  assert.deepEqual(note.tabs.map((t) => [t.title, t.parentKey]), [["A", null], ["A1", "f0"], ["B", null]]);
});

test("markdownToNoteHtml escapes text and supports the limited syntax", () => {
  const html = markdownToNoteHtml("# Title\nSome **bold** and *it* <script>x</script>\n\n- one\n- two\n\n1. first\n\n> quote\n---\n[ok](https://a.com/x?a=1&b=2) [bad](javascript:alert(1))");
  assert.match(html, /^<h2>Title<\/h2>/);
  assert.match(html, /<strong>bold<\/strong> and <em>it<\/em> &lt;script&gt;/);
  assert.match(html, /<ul><li>one<\/li><li>two<\/li><\/ul><ol><li>first<\/li><\/ol>/);
  assert.match(html, /<blockquote>quote<\/blockquote><hr>/);
  assert.match(html, /<a href="https:\/\/a\.com\/x\?a=1&amp;b=2">ok<\/a> bad/);
  assert.doesNotMatch(html, /javascript:/);
});

test("sourcesHtml lists only http(s) links", () => {
  assert.equal(sourcesHtml([]), "");
  const html = sourcesHtml([{ title: "A <b>", url: "https://a.com" }, { title: "x", url: "ftp://b" }]);
  assert.equal(html, '<h3>Sources</h3><ul><li><a href="https://a.com">A &lt;b&gt;</a></li></ul>');
});
