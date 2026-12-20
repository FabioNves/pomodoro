// The shared list of business functions, the same in movez-studio (where an
// organization picks its functions) and here (where an area shows them).
// Core functions make and sell what the organization offers; the others
// support them. Shared with the browser; no imports.

export const FUNCTIONS = [
  { id: "marketing", name: "Marketing & Strategy", core: true },
  { id: "sales", name: "Sales & Business Development", core: true },
  { id: "delivery", name: "Service Delivery", core: true },
  { id: "quality", name: "Quality Assurance", core: false },
  { id: "finance", name: "Finance & Accounting", core: false },
  { id: "legal", name: "Legal & Compliance", core: false },
  { id: "people", name: "Human Resources", core: false },
  { id: "operations", name: "Operations & Administration", core: false },
];

/** The name of a function id, or null for an id this list does not know. */
export const functionName = (id) => FUNCTIONS.find((f) => f.id === id)?.name || null;

/** The known functions among `ids`, core ones first, each group in list order. */
export function functionsOf(ids) {
  const picked = new Set(Array.isArray(ids) ? ids : []);
  const known = FUNCTIONS.filter((f) => picked.has(f.id));
  return [...known.filter((f) => f.core), ...known.filter((f) => !f.core)];
}
