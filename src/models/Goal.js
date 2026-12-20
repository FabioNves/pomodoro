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
}, { timestamps: true });
schema.index({ user: 1, cadence: 1, periodStart: 1 });
export default mongoose.models.Goal || mongoose.model("Goal", schema);
