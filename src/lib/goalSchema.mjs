import { z } from "zod";
import { goalItems } from "./goals.mjs";
const goalListSchema = z.union([z.string().max(4000), z.array(z.string().trim().max(4000)).max(50)])
  .transform(goalItems)
  .refine((items) => items.length <= 50 && items.join("\n").length <= 4000, "Use up to 50 items and 4,000 characters in each list")
  .default([]);
export const idSchema = z.string().regex(/^[a-f\d]{24}$/i);
export const cadenceSchema = z.enum(["year", "month", "week"]);
// A stored subdocument comes back with mongoose's extras when the route re-validates; only these keys are kept.
const figureNumber = z.preprocess((v) => (v === "" || v == null ? null : Number(v)), z.number().finite().min(-1e12).max(1e12).nullable());
export const measureSchema = z.object({
  source: z.enum(["typed", "timer", "studio"]),
  label: z.string().trim().max(60).default(""),
  target: z.preprocess((v) => Number(v), z.number().finite().positive("Give the goal a target above 0").max(1e12)),
  value: figureNumber.default(null),
  figure: z.string().trim().max(80).default(""),
  scope: z.enum(["area", "all"]).default("area"),
}).refine((m) => m.source !== "studio" || m.figure, { message: "Pick the Studio number", path: ["figure"] });
export const goalFields = z.object({
  outcome: z.string().trim().min(1).max(200),
  purpose: goalListSchema,
  metric: z.string().trim().max(2000).default(""),
  action: goalListSchema,
  deadline: z.string().date(),
  cadence: cadenceSchema,
  periodStart: z.string().date(),
  priority: z.number().int().min(1).max(3).default(2),
  order: z.number().finite().default(0),
  completed: z.boolean().default(false),
  // A stored ObjectId comes back as an object when the route re-validates a goal.
  area: z.preprocess((v) => (v == null || v === "" ? null : String(v)), idSchema.nullable()).default(null),
  measure: measureSchema.nullable().default(null),
});
export const goalCreateSchema = goalFields.refine((g) => g.deadline >= g.periodStart, { message: "Deadline cannot precede the goal period", path: ["deadline"] });
export const goalUpdateSchema = goalFields.partial().extend({ id: idSchema });
export const reviewSchema = z.object({
  cadence: cadenceSchema, date: z.string().date(), weekStartsOn: z.enum(["monday", "sunday"]),
  reflection: z.string().max(12000), completed: z.boolean(),
  items: z.array(z.object({
    kind: z.enum(["goal", "task", "weekTask"]), id: idSchema,
    planId: idSchema.optional(),
    date: z.string().date(), startMinute: z.number().int().min(0).max(1439).nullable(),
  })).max(300).refine((items) => new Set(items.map((i) => `${i.kind}:${i.id}`)).size === items.length, "Duplicate selections"),
});
/** Ticking a planning session done (or not) from the calendar: nothing is scheduled. */
export const reviewDoneSchema = z.object({
  cadence: cadenceSchema, date: z.string().date(), weekStartsOn: z.enum(["monday", "sunday"]), completed: z.boolean(),
});
