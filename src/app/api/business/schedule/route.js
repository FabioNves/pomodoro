import { z } from "zod";
import { connectToDB } from "@/lib/db";
import Business from "@/models/Business";
import BusinessWorkItem from "@/models/BusinessWorkItem";
import BusinessDependency from "@/models/BusinessDependency";
import BusinessPlanSettings from "@/models/BusinessPlanSettings";
import { requireUser } from "@/lib/sessionAuth";
import { validateJsonBody } from "@/utils/apiValidation";
import { SIGN_IN, run } from "@/lib/business/server";
import { normaliseEstimate } from "@/lib/business/engine";

// The Plan (Gantt) across all of a user's businesses: the open work items,
// the prerequisites between them and the plan settings. The schedule itself
// (critical path, dates) is worked out in the browser by planSchedule() in
// src/lib/business/engine.js, so a setting changes the chart at once.

const DEFAULTS = { hoursPerDay: 4, workdays: [1, 2, 3, 4, 5], mode: "solo" };

const settingsDto = (doc) => ({
  hoursPerDay: doc?.hoursPerDay ?? DEFAULTS.hoursPerDay,
  workdays: doc?.workdays?.length ? [...doc.workdays] : DEFAULTS.workdays,
  mode: doc?.mode || DEFAULTS.mode,
});

// GET /api/business/schedule
export async function GET(req) {
  const auth = await requireUser(req, SIGN_IN);
  if (!auth.ok) return auth.response;

  return run("GET schedule", async () => {
    await connectToDB();
    const [businesses, items, settings] = await Promise.all([
      Business.find({ user: auth.userId }).sort({ createdAt: 1 }).select("name target link"),
      BusinessWorkItem.find({ user: auth.userId, status: { $ne: "completed" } }).select("business title phaseKey status estimate order idea link"),
      BusinessPlanSettings.findOne({ user: auth.userId }),
    ]);
    const ids = items.map((item) => item._id);
    const dependencies = ids.length
      ? await BusinessDependency.find({ user: auth.userId, item: { $in: ids }, dependsOn: { $in: ids } }).select("item dependsOn")
      : [];
    return Response.json({
      businesses: businesses.map((b) => ({
        id: String(b._id),
        name: b.name,
        target: b.target || null,
        link: b.link?.href ? { label: b.link.label || "Open", href: b.link.href } : null,
      })),
      items: items.map((item) => ({
        id: String(item._id),
        business: String(item.business),
        title: item.title,
        phase: item.phaseKey,
        status: item.status,
        estimate: normaliseEstimate(item.estimate),
        order: item.order ?? 0,
        idea: item.idea ? String(item.idea) : null,
        link: item.link?.href ? { label: item.link.label || "Open", href: item.link.href } : null,
      })),
      dependencies: dependencies.map((d) => ({ item: String(d.item), dependsOn: String(d.dependsOn) })),
      settings: settingsDto(settings),
    });
  });
}

// PUT /api/business/schedule  { hoursPerDay?, workdays?, mode? }
export async function PUT(req) {
  const auth = await requireUser(req, SIGN_IN);
  if (!auth.ok) return auth.response;
  const body = await validateJsonBody(
    req,
    z.object({
      hoursPerDay: z.number().min(0.5).max(16).optional(),
      workdays: z.array(z.number().int().min(0).max(6)).min(1).max(7).optional(),
      mode: z.enum(["solo", "parallel"]).optional(),
    }),
  );
  if (!body.ok) return body.response;

  return run("PUT schedule settings", async () => {
    await connectToDB();
    const patch = { ...body.data };
    if (patch.workdays) patch.workdays = [...new Set(patch.workdays)].sort();
    const doc = await BusinessPlanSettings.findOneAndUpdate(
      { user: auth.userId },
      { $set: patch, $setOnInsert: { user: auth.userId } },
      { new: true, upsert: true },
    );
    return Response.json({ settings: settingsDto(doc) });
  });
}
