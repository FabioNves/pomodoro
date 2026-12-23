import mongoose from "mongoose";
const schema = new mongoose.Schema({
  user: { type: String, required: true, index: true },
  outcome: { type: String, required: true },
  purpose: { type: [String], default: [] }, metric: String,
  action: { type: [String], default: [] },
  deadline: { type: String, required: true },
  cadence: { type: String, enum: ["year", "month", "week"], required: true },
  periodStart: { type: String, required: true },
  priority: { type: Number, default: 2 }, order: { type: Number, default: 0 },
  completed: { type: Boolean, default: false },
  // The Planner area (Project) this goal is an objective of; null = a personal goal.
  area: { type: mongoose.Schema.Types.ObjectId, ref: "Project", default: null },
  // A number to reach (src/lib/goals.mjs MEASURE_SOURCES): where today's value comes from, the target and its
  // unit; `value` is the typed one, `figure` the Studio figure id, `scope` the timer's ("area" or "all").
  measure: {
    type: new mongoose.Schema({
      source: { type: String, enum: ["typed", "timer", "studio"], required: true },
      label: { type: String, default: "" },
      target: { type: Number, required: true },
      value: { type: Number, default: null },
      figure: { type: String, default: "" },
      scope: { type: String, enum: ["area", "all"], default: "area" },
    }, { _id: false }),
    default: null,
  },
}, { timestamps: true });
schema.index({ user: 1, cadence: 1, periodStart: 1 });
export default mongoose.models.Goal || mongoose.model("Goal", schema);
