import test from "node:test";
import assert from "node:assert/strict";
import { accountTitle, fallbackTitle, oembedUrl, suggestTitle, titleFromOembed, titleFromShareText } from "../src/lib/notebook/postTitle.js";

const json = (data, ok = true) => async () => ({ ok, json: async () => data });
const never = async () => { throw new Error("network"); };
const NOW = new Date("2026-11-29T10:00:00Z");

test("share text: an app's title wins, links and 'shared via' noise are dropped", () => {
  assert.equal(titleFromShareText({ title: " How we grew to 1M ", texts: ["https://youtu.be/x"] }), "How we grew to 1M");
  assert.equal(titleFromShareText({ texts: ["Five study tips that work https://x.com/a/status/1"] }), "Five study tips that work");
  assert.equal(titleFromShareText({ texts: ["Check out this video https://tiktok.com/@a/video/1"] }), "");
  assert.equal(titleFromShareText({ texts: ["#fyp #viral https://tiktok.com/@a/video/1"] }), "");
  assert.equal(titleFromShareText({ texts: ["x".repeat(300)] }).length, 120);
});

test("oEmbed endpoints only for YouTube, TikTok and X (never Instagram)", () => {
  assert.match(oembedUrl("https://www.youtube.com/watch?v=abc"), /^https:\/\/www\.youtube\.com\/oembed/);
  assert.match(oembedUrl("https://www.tiktok.com/@a/video/1"), /^https:\/\/www\.tiktok\.com\/oembed/);
  assert.match(oembedUrl("https://x.com/a/status/1"), /^https:\/\/publish\.twitter\.com\/oembed/);
  assert.equal(oembedUrl("https://www.instagram.com/reel/ABC/"), null);
});

test("X: the tweet text from its embed HTML, without links, capped", () => {
  const html = '<blockquote class="twitter-tweet"><p lang="en">just setting up my twttr <a href="https://t.co/x">pic.twitter.com/x</a></p>&mdash; jack (@jack) <a href="https://twitter.com/jack/status/20">March 21, 2006</a></blockquote>';
  assert.equal(titleFromOembed("https://x.com/jack/status/20", { html }), "just setting up my twttr");
});

test("accounts from the link when nothing else answers", () => {
  assert.equal(accountTitle("https://www.instagram.com/duolingo/reel/ABC/"), "@duolingo reel");
  assert.equal(accountTitle("https://www.instagram.com/reel/ABC/"), "Instagram reel");
  assert.equal(accountTitle("https://www.instagram.com/p/ABC/"), "Instagram post");
  assert.equal(accountTitle("https://www.tiktok.com/@scout/video/1"), "@scout video");
  assert.equal(accountTitle("https://x.com/jack/status/20"), "@jack on X");
  assert.equal(accountTitle("https://example.com/a"), "");
  assert.equal(fallbackTitle("https://example.com/a", NOW), "Saved post · 29 Nov");
});

test("suggestTitle: share text, then oEmbed, then account, then platform + date; never throws", async () => {
  assert.equal(await suggestTitle("https://youtu.be/x", { share: { title: "From the app" }, fetchImpl: never }), "From the app");
  assert.equal(await suggestTitle("https://www.youtube.com/watch?v=x", { fetchImpl: json({ title: "Video title" }) }), "Video title");
  // TikTok's oEmbed may answer without a title now: fall back to the account.
  assert.equal(await suggestTitle("https://www.tiktok.com/@scout/video/1", { fetchImpl: json({ type: "video" }) }), "@scout video");
  assert.equal(await suggestTitle("https://www.youtube.com/watch?v=x", { fetchImpl: never, now: NOW }), "YouTube · 29 Nov");
  assert.equal(await suggestTitle("https://www.youtube.com/watch?v=x", { fetchImpl: json({}, false), now: NOW }), "YouTube · 29 Nov");
  let called = false;
  assert.equal(await suggestTitle("https://www.instagram.com/duolingo/reel/A/", { fetchImpl: async () => { called = true; return {}; } }), "@duolingo reel");
  assert.equal(called, false, "Instagram is never fetched");
});
