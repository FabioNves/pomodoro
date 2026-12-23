import mongoose from "mongoose";
import { estimateSchema } from "./BusinessWorkItem.js";

// An idea waiting to be decided, in the Inbox of its area (Operations →
// Areas, the area page). Ideas are written down the moment they come (the
// area's "+ Idea", the Capture page) instead of being started on the spot;
// "Start" plans one into its area as a project (POST /api/business/ideas/plan).
// Ideas from before every idea had an area may have none: the Areas
// overview lists them to be filed.
//
// Only three statuses are stored:
//   inbox    waiting to be decided (`revisitOn` puts it off until that day)
//   planned  turned into work items in a business (see BusinessWorkItem.idea)
//   dropped  let go of
// Whether a planned idea is active or done follows from its work items
// (ideaStateOf in src/lib/business/engine.js).
//
// `tasks` is the breakdown kept while the idea waits: what the user kept of
// the AI's suggestion, or wrote. `after` holds the positions of the tasks a
// task waits for; they become BusinessDependency edges when the idea is
// planned.

export const IDEA_STATUS_VALUES = ["inbox", "planned", "dropped"];

const ideaTaskSchema = new mongoose.Schema(
  {
    title: { type: String, required: true, trim: true, maxlength: 160 },
    phase: { type: String, default: "build" },
    area: { type: String, default: "", trim: true, maxlength: 60 },
    estimate: { type: estimateSchema, default: null },
    after: { type: [Number], default: [] },
  },
  { _id: false },
);

const businessIdeaSchema = new mongoose.Schema(
  {
    user: { type: String, required: true, index: true },
    title: { type: String, required: true, trim: true, maxlength: 160 },
    notes: { type: String, default: "", maxlength: 5000 },
    business: { type: mongoose.Schema.Types.ObjectId, ref: "Business", default: null },
    // Set when planned: the area (Planner project id) and the project
    // (milestone id) it became.
    area: { type: String, default: null },
    project: { type: String, default: null },
    // Set when planned: "quick" (a short checklist) or "project".
    kind: { type: String, enum: ["project", "quick"], default: null },
    status: { type: String, enum: IDEA_STATUS_VALUES, default: "inbox" },
    revisitOn: { type: String, default: null }, // "YYYY-MM-DD"
    tasks: { type: [ideaTaskSchema], default: [] },
    source: { type: String, default: "inbox", maxlength: 20 },
    plannedAt: { type: Date, default: null },
    droppedAt: { type: Date, default: null },
  },
  { timestamps: true },
);

businessIdeaSchema.index({ user: 1, status: 1, createdAt: -1 });

export default mongoose.models.BusinessIdea || mongoose.model("BusinessIdea", businessIdeaSchema);
