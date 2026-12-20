import test from "node:test";
import assert from "node:assert/strict";
import { TOPICS, functionOfTopic } from "../src/lib/business/topics.js";
import { FUNCTIONS } from "../src/lib/business/functions.js";

test("every task topic folds into a known business function", () => {
  const ids = new Set(FUNCTIONS.map((f) => f.id));
  for (const topic of TOPICS) assert.ok(ids.has(topic.fn), `${topic.key} → ${topic.fn}`);
  assert.equal(functionOfTopic("money"), "finance");
  assert.equal(functionOfTopic("customers"), "sales");
  assert.equal(functionOfTopic(null), null);
  assert.equal(functionOfTopic("nope"), null);
});
