import mongoose from "mongoose";
import { requireUser } from "@/lib/sessionAuth";
import { connectToDB } from "@/lib/db";
import Goal from "@/models/Goal";
import Task from "@/models/Task";
import WeekPlan from "@/models/WeekPlan";
import PlanningReview from "@/models/PlanningReview";
import { reviewSchema, reviewDoneSchema } from "@/lib/goalSchema.mjs";
import { periodStart, periodEnd, reviewPeriods, shiftDate, reviewsOn } from "@/lib/goals.mjs";
import { validateJsonBody, jsonError } from "@/utils/apiValidation";

export async function GET(req) {
  try {
    const auth = await requireUser(req, { feature: "planner" });
    if (!auth.ok) return auth.response;
    await connectToDB();
    return Response.json(await PlanningReview.find({ user: auth.userId }).sort({ date: -1 }));
  } catch (e) { console.error(e); return jsonError(500, "Could not load planning reviews"); }
}

export async function PUT(req) {
  try {
    const auth = await requireUser(req, { feature: "planner" });
    if (!auth.ok) return auth.response;
    const body = await validateJsonBody(req, reviewSchema);
    if (!body.ok) return body.response;
    const data = body.data;
    if (!reviewsOn(data.date).includes(data.cadence)) return jsonError(400, "Choose a Sunday, month end, or year end for this review");
    const { next } = reviewPeriods(data.date, data.cadence, data.weekStartsOn);
    const end = periodEnd(next, data.cadence);
    if (data.items.some((i) => i.date < next || i.date > end)) return jsonError(400, "Schedule selections within the next period");
    await connectToDB();
    const owner = { user: auth.userId };
    let result;
    // Completing a review is one atomic change: reflection, priorities and
    // calendar placement either all save or all remain as they were.
    await mongoose.connection.transaction(async (session) => {
      const plans = await WeekPlan.find(owner).session(session);
      const changed = new Set();
      for (const [order, item] of data.items.entries()) {
        if (item.kind === "goal") {
          const goal = await Goal.findOne({ ...owner, _id: item.id }).session(session);
          if (!goal || goal.cadence !== data.cadence) throw new Error("A selected goal is no longer available. Remove it and try again.");
          if (data.completed) {
            goal.periodStart = next; goal.deadline = item.date; goal.priority = 1; goal.order = order;
            await goal.save({ session });
          }
        } else if (item.kind === "task") {
          const task = await Task.findOne({ ...owner, _id: item.id }).session(session);
          if (!task) throw new Error("A selected task is no longer available. Remove it and try again.");
          if (data.completed) {
            task.scheduledDate = new Date(`${item.date}T00:00:00Z`);
            task.startMinute = item.startMinute; task.order = order; task.scheduledForLater = false;
            await task.save({ session });
          }
        } else {
          const source = plans.find((p) => p.days.some((d) => d.tasks.some((t) => String(t._id) === item.id)));
          const sourceDay = source?.days.find((d) => d.tasks.some((t) => String(t._id) === item.id));
          const task = sourceDay?.tasks.id(item.id);
          if (!task) throw new Error("A selected calendar task is no longer available. Remove it and try again.");
          if (data.completed) {
            const start = periodStart(item.date, "week", data.weekStartsOn);
            let target = plans.find((p) => p.weekStart === start);
            if (!target) {
              target = new WeekPlan({ ...owner, name: `Week of ${start}`, weekStart: start });
              plans.push(target);
            }
            const dayIndex = Array.from({ length: 7 }, (_, i) => shiftDate(start, i)).indexOf(item.date);
            const moved = task.toObject();
            // A moved cycle occurrence must not suppress a different week's occurrence.
            if (source.weekStart !== start) {
              if (moved.routineTask) {
                const origin = Number.isInteger(moved.originDay) ? moved.originDay : sourceDay.dayOfWeek;
                source.days.find((d) => d.dayOfWeek === origin)?.deferredRoutineTasks.addToSet(moved.routineTask);
              }
              moved.routineTask = null; moved.originDay = null;
            }
            else if (moved.routineTask && moved.originDay == null && sourceDay.dayOfWeek !== dayIndex) moved.originDay = sourceDay.dayOfWeek;
            sourceDay.tasks.pull(item.id);
            target.days.find((d) => d.dayOfWeek === dayIndex).tasks.push({ ...moved, startMinute: item.startMinute, order });
            if (moved.project && !target.projects.some((p) => String(p) === String(moved.project))) target.projects.push(moved.project);
            changed.add(source); changed.add(target);
          }
        }
        // Even a dated project task needs a corresponding week in the picker.
        if (data.completed && item.kind === "task") {
          const start = periodStart(item.date, "week", data.weekStartsOn);
          if (!plans.some((p) => p.weekStart === start)) {
            const plan = new WeekPlan({ ...owner, name: `Week of ${start}`, weekStart: start });
            plans.push(plan); changed.add(plan);
          }
        }
      }
      for (const plan of changed) await plan.save({ session });
      result = await PlanningReview.findOneAndUpdate(
        { ...owner, cadence: data.cadence, date: data.date },
        { $set: { ...data, ...owner } }, { upsert: true, new: true, runValidators: true, session },
      );
    });
    return Response.json(result);
  } catch (e) {
    console.error(e);
    if (e.message?.includes("no longer available")) return jsonError(409, e.message);
    return jsonError(500, "Could not save this review. Your plan has not changed; please try again.");
  }
}

// Marks a planning session done or not done without touching goals or tasks.
export async function PATCH(req) {
  try {
    const auth = await requireUser(req, { feature: "planner" });
    if (!auth.ok) return auth.response;
    const body = await validateJsonBody(req, reviewDoneSchema);
    if (!body.ok) return body.response;
    const { cadence, date, weekStartsOn, completed } = body.data;
    if (!reviewsOn(date).includes(cadence)) return jsonError(400, "Choose a Sunday, month end, or year end for this review");
    await connectToDB();
    const result = await PlanningReview.findOneAndUpdate(
      { user: auth.userId, cadence, date },
      { $set: { completed }, $setOnInsert: { weekStartsOn, reflection: "", items: [] } },
      { upsert: true, new: true },
    );
    return Response.json(result);
  } catch (e) { console.error(e); return jsonError(500, "Could not update this planning session"); }
}
