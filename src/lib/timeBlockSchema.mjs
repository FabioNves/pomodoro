import { z } from "zod";
import { validBlockDate } from "./timeBlocks.mjs";

export const timeBlockIdSchema = z.string().regex(/^[0-9a-fA-F]{24}$/, "Invalid id");
const date = z.string().refine(validBlockDate, "Choose a valid date");
const fields = {
  title: z.string().trim().min(1, "Enter a name").max(200),
  location: z.string().trim().max(300).default(""),
  color: z.string().regex(/^#[0-9a-fA-F]{6}$/, "Choose a color"),
  startDate: date,
  startMinute: z.number().int().min(0).max(1439),
  durationMinutes: z.number().int().min(15).max(1440),
  repeat: z.enum(["once", "daily", "weekly"]),
  weekdays: z.array(z.number().int().min(0).max(6)).max(7).default([]),
  endDate: z.union([z.literal(""), date]).default(""),
};
function validateSchedule(schema) {
  return schema.superRefine((block, ctx) => {
    if (block.repeat === "weekly" && !block.weekdays.length) ctx.addIssue({ code: "custom", path: ["weekdays"], message: "Choose at least one weekday" });
    if (block.repeat !== "once" && block.endDate && block.endDate < block.startDate) ctx.addIssue({ code: "custom", path: ["endDate"], message: "End date must be on or after the start date" });
  });
}
export const timeBlockSchema = validateSchedule(z.object(fields));
// Updates send the whole editable schedule, making cross-field checks atomic.
export const timeBlockUpdateSchema = validateSchedule(z.object({ ...fields, id: timeBlockIdSchema }));
