import { test } from "node:test";
import assert from "node:assert/strict";
import { noteImageIds, signNoteImages, NOTE_IMAGE_SRC } from "../src/lib/notebook/noteImages.js";

const A = "a".repeat(24), B = "0123456789abcdef01234567";

test("finds each image's file id once, in order", () => {
  const html = `<p>x</p><img data-nb-file="${B}" src="blob:1"><p><img src="/old" data-nb-file='${A}'></p><img data-nb-file="${B}">`;
  assert.deepEqual(noteImageIds(html), [B, A]);
  assert.deepEqual(noteImageIds("<p>no images</p>"), []);
});

test("re-signs every image and drops images without a file id", () => {
  const html = `<p>a</p><img data-nb-file="${A}" src="/api/notebook/posts/file?id=old&amp;sig=x" onerror="alert(1)"><img src="https://evil.example/x.png">`;
  const out = signNoteImages(html, (id) => `/api/notebook/posts/file?id=${id}&sig=new`);
  assert.equal(out, `<p>a</p><img data-nb-file="${A}" src="/api/notebook/posts/file?id=${A}&amp;sig=new" alt="">`);
});

test("leaves notes without images untouched", () => {
  assert.equal(signNoteImages("<p>hi</p>", () => "x"), "<p>hi</p>");
  assert.equal(signNoteImages("", () => "x"), "");
});

test("only the notebook's file route and local previews are allowed as sources", () => {
  assert.ok(NOTE_IMAGE_SRC.test("/api/notebook/posts/file?id=1"));
  assert.ok(NOTE_IMAGE_SRC.test("blob:https://app/123"));
  assert.ok(!NOTE_IMAGE_SRC.test("https://evil.example/x.png"));
  assert.ok(!NOTE_IMAGE_SRC.test("javascript:alert(1)"));
});
