// The Business page v2 groups a business's own standing work (the work
// items that belong to no project) by topic instead of by the six phases.
// The items keep their phase and area; a topic is only a way of reading
// them. Shared with the browser.

import { PHASES } from "./phases.js";

const moduleByArea = new Map();
for (const phase of PHASES) for (const area of phase.areas) moduleByArea.set(`${phase.key}:${area.label}`, area.module || null);

const LEGAL = /legal|admin|compliance|contract|tax|licen|insurance|gdpr|privacy|terms|accounting/i;

/**
 * In order: the first topic that matches an item takes it. `add` is the
 * phase and area a new item of that topic is filed under.
 */
export const TOPICS = [
  { key: "legal", label: "Legal & admin", fn: "legal", add: { phase: "define", area: "Legal & admin" }, match: (item) => LEGAL.test(item.area || "") },
  { key: "definition", label: "Definition", fn: "marketing", add: { phase: "define", area: "Business identity" }, match: (item) => item.phase === "define" },
  { key: "team", label: "Team & HR", fn: "people", add: { phase: "build", area: "Team responsibilities" }, match: (_, module) => module === "hr" },
  { key: "money", label: "Money", fn: "finance", add: { phase: "operate", area: "Finance" }, match: (_, module) => module === "finance" },
  { key: "customers", label: "Customers & sales", fn: "sales", add: { phase: "launch", area: "Customers" }, match: (_, module) => module === "crm" },
  { key: "growth", label: "Numbers & growth", fn: "marketing", add: { phase: "improve", area: "Experiments" }, match: (item) => item.phase === "measure" || item.phase === "improve" },
  { key: "running", label: "Running it", fn: "operations", add: { phase: "build", area: "Processes" }, match: () => true },
];

/**
 * Topics are being folded into the business functions (functions.js): each
 * topic names the function its standing work belongs to (`fn`), so an area
 * connected to a Studio organization reads its standing work by function.
 */
export const functionOfTopic = (key) => TOPICS.find((topic) => topic.key === key)?.fn || null;

/** The topic key of a work item. */
export function topicOf(item) {
  const module = moduleByArea.get(`${item.phase}:${item.area}`) || null;
  return TOPICS.find((topic) => topic.match(item, module)).key;
}

/** Map(topic key → items), every topic present, for the items outside projects. */
export function itemsByTopic(items = []) {
  const out = new Map(TOPICS.map((topic) => [topic.key, []]));
  for (const item of items) if (!item.project) out.get(topicOf(item)).push(item);
  return out;
}
