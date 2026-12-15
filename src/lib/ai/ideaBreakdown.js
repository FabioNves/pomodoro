// AI breakdown of an idea into the tasks it takes, with three time guesses
// per task (PERT: best case, most likely, worst case) and the order they go
// in. Server only.
//
// Nothing here is stored: the browser lists the tasks, the user removes and
// edits what they do not need, and only what is kept is saved.

import { chatJson, AiError, isOpenAiConfigured } from "@/lib/ai/openai";
import { PHASES, PHASE_KEYS, LIMITS } from "@/lib/business/phases";
import { cleanTaskOrder, normaliseEstimate } from "@/lib/business/engine";

export { AiError, isOpenAiConfigured };

const MAX_TASKS = 12;

const SCHEMA = {
  type: "object",
  properties: {
    tasks: {
      type: "array",
      items: {
        type: "object",
        properties: {
          title: { type: "string", description: "The task as a short action, 3-9 words, starting with a verb." },
          phase: { type: "string", enum: PHASE_KEYS, description: "The business phase the task belongs to." },
          area: { type: "string", description: "One of the listed areas of that phase." },
          optimistic: { type: "number", description: "Hours if everything goes well." },
          likely: { type: "number", description: "Most likely hours." },
          pessimistic: { type: "number", description: "Hours if it goes badly (not a disaster)." },
          after: {
            type: "array",
            items: { type: "integer" },
            description: "0-based positions of earlier tasks in this list that must be finished first.",
          },
        },
        required: ["title", "phase", "area", "optimistic", "likely", "pessimistic", "after"],
        additionalProperties: false,
      },
    },
  },
  required: ["tasks"],
  additionalProperties: false,
};

const AREAS = PHASES.map((phase) => `- ${phase.key}: ${phase.areas.map((area) => area.label).join(", ")}`).join("\n");

const SYSTEM = `You help a solo founder who builds software products turn one idea into a short, practical task list.

Rules:
- Between 3 and ${MAX_TASKS} tasks. Fewer is better: only what is needed to get the idea done and in use.
- Each task is one piece of work a single person can finish in one sitting or a few days, not a vague goal.
- Times are hours of focused work by one person. Give three guesses: optimistic, likely, pessimistic (optimistic <= likely <= pessimistic). Be honest; small tasks can be 0.5.
- "after" lists the positions (0-based) of earlier tasks that must be done first. Only point backwards. Leave it empty when a task can start at once.
- Pick the phase and one of its areas from this list:
${AREAS}
- Write in the same language as the idea.`;

/**
 * Suggest the tasks for an idea.
 * @param {{ title: string, notes?: string, businessName?: string, existing?: string[] }} input
 */
export async function suggestIdeaTasks({ title, notes = "", businessName = "", existing = [] }) {
  const user = [
    `Idea: ${title}`,
    notes ? `Notes: ${notes}` : null,
    businessName ? `It belongs to the business or product: ${businessName}` : null,
    existing.length ? `Tasks already listed (do not repeat them): ${existing.join("; ")}` : null,
  ]
    .filter(Boolean)
    .join("\n");

  const { data, model } = await chatJson({
    system: SYSTEM,
    user,
    schema: SCHEMA,
    schemaName: "idea_tasks",
    maxTokens: 1800,
    timeoutMs: 45000,
  });
  return { tasks: normaliseIdeaTasks(data?.tasks), model };
}

/** Bounded, cleaned tasks: known phases, short texts, ordered estimates, valid "after". */
export function normaliseIdeaTasks(raw) {
  const list = (Array.isArray(raw) ? raw : []).slice(0, MAX_TASKS);
  const cap = (n) => Math.min(LIMITS.estimateHours, Math.max(0, Number(n) || 0));
  const all = list.map((task) => {
    const title = String(task?.title || "").trim().slice(0, LIMITS.title);
    const phase = PHASE_KEYS.includes(task?.phase) ? task.phase : "build";
    const areas = PHASES.find((p) => p.key === phase).areas.map((a) => a.label);
    const area = areas.find((a) => a.toLowerCase() === String(task?.area || "").trim().toLowerCase()) || areas[0];
    const estimate = normaliseEstimate({ optimistic: cap(task?.optimistic), likely: cap(task?.likely), pessimistic: cap(task?.pessimistic) });
    // Only backwards: a task can wait for one written before it.
    const after = (Array.isArray(task?.after) ? task.after : []).filter((n) => Number.isInteger(n));
    return { title, phase, area, estimate, after };
  });
  all.forEach((task, index) => {
    task.after = task.after.filter((before) => before >= 0 && before < index);
  });
  // Tasks with no title are left out; the positions of the rest move up.
  const newIndex = new Map();
  all.forEach((task, index) => {
    if (task.title) newIndex.set(index, newIndex.size);
  });
  const kept = all
    .filter((task) => task.title)
    .map((task) => ({ ...task, after: task.after.filter((b) => newIndex.has(b)).map((b) => newIndex.get(b)) }));
  return cleanTaskOrder(kept);
}
