import mongoose from "mongoose";

const timeBlockSchema = new mongoose.Schema({
  title: { type: String, required: true, maxlength: 200 },
  location: { type: String, default: "", maxlength: 300 },
  color: { type: String, required: true, match: /^#[0-9a-fA-F]{6}$/ },
  startDate: { type: String, required: true },
  startMinute: { type: Number, required: true, min: 0, max: 1439 },
  durationMinutes: { type: Number, required: true, min: 15, max: 1440 },
  repeat: { type: String, enum: ["once", "daily", "weekly"], default: "once" },
  weekdays: [{ type: Number, min: 0, max: 6 }],
  endDate: { type: String, default: "" },
  user: { type: String, index: true },
  sessionId: { type: String, index: true },
  isTemporary: { type: Boolean, default: false },
}, { timestamps: true });

export default mongoose.models.TimeBlock || mongoose.model("TimeBlock", timeBlockSchema);
