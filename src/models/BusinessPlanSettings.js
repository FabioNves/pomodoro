import mongoose from "mongoose";

// How the Plan (Gantt) in Operations turns hours of work into dates, one
// document per user: the focused hours a working day gives to business
// work, the weekdays that count (0 = Sunday … 6 = Saturday) and the view
// (one person doing everything in turn, or textbook CPM in parallel).

const businessPlanSettingsSchema = new mongoose.Schema(
  {
    user: { type: String, required: true, unique: true },
    hoursPerDay: { type: Number, default: 4, min: 0.5, max: 16 },
    workdays: { type: [Number], default: [1, 2, 3, 4, 5] },
    mode: { type: String, enum: ["solo", "parallel"], default: "solo" },
  },
  { timestamps: true },
);

export default mongoose.models.BusinessPlanSettings || mongoose.model("BusinessPlanSettings", businessPlanSettingsSchema);
