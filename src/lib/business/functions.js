// The shared list of business functions, the same in movez-studio (where an
// organization picks its functions) and here (where an area shows them).
// Shared with the browser; no imports.

export const FUNCTIONS = [
  { id: "marketing", name: "Strategy & Marketing" },
  { id: "sales", name: "Sales" },
  { id: "delivery", name: "Delivery" },
  { id: "quality", name: "Quality" },
  { id: "finance", name: "Finance" },
  { id: "legal", name: "Legal & Admin" },
  { id: "people", name: "People" },
  { id: "operations", name: "Operations" },
];

/** The name of a function id, or null for an id this list does not know. */
export const functionName = (id) => FUNCTIONS.find((f) => f.id === id)?.name || null;
