import mongoose from "mongoose";
const schema = new mongoose.Schema({
  user: { type: String, required: true }, cadence: String, date: String,
  weekStartsOn: String, reflection: String, completed: { type: Boolean, default: false },
  items: [{ _id: false, kind: String, id: String, planId: String, date: String, startMinute: Number }],
}, { timestamps: true });
schema.index({ user: 1, cadence: 1, date: 1 }, { unique: true });
export default mongoose.models.PlanningReview || mongoose.model("PlanningReview", schema);
