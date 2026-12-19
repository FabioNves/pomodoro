import mongoose from "mongoose";

// A business the user is creating and running. It owns six BusinessPhase
// documents, the BusinessWorkItem documents under them, the
// BusinessDependency edges between those items, its BusinessMetric numbers
// and a BusinessActivity log. Progress is never stored here: it is derived
// from the work items (src/lib/business/engine.js).
//
// `loops` are the improvement loops: each one is a pass round the cycle
// (Define → … → Improve) for a single change, made of one work item per
// phase that carries the loop's id. `cycle` counts the passes started,
// the initial setup being the first.

const loopSchema = new mongoose.Schema(
  {
    title: { type: String, required: true, trim: true, maxlength: 160 },
    number: { type: Number, required: true },
    // The work item that prompted the loop, when it was started from one.
    origin: { type: mongoose.Schema.Types.ObjectId, ref: "BusinessWorkItem", default: null },
  },
  { timestamps: { createdAt: true, updatedAt: false } },
);

const businessSchema = new mongoose.Schema(
  {
    user: { type: String, required: true, index: true },
    name: { type: String, required: true, trim: true, maxlength: 120 },
    // Key of BUSINESS_TYPES in src/lib/business/phases.js.
    type: { type: String, default: "other" },
    description: { type: String, default: "", trim: true, maxlength: 1000 },
    currency: { type: String, default: "EUR" },
    // The day it should be done by ("YYYY-MM-DD"): the Plan shows the chance
    // of making it (PERT).
    target: { type: String, default: null },
    // The Planner project (Project id) that is this business's area: its
    // projects are that area's milestones, its tasks the area's tasks.
    area: { type: String, default: null, index: true },
    // Its movez-studio org (id), for the Plan's read-only status; null =
    // the org with the same name, "none" = no org.
    studioOrg: { type: String, default: null, maxlength: 40 },
    // Where the work on it happens (a movez-studio org, the Lexis admin…).
    link: {
      type: new mongoose.Schema(
        { label: { type: String, maxlength: 60 }, href: { type: String, maxlength: 300 } },
        { _id: false },
      ),
      default: null,
    },
    cycle: { type: Number, default: 1 },
    loops: { type: [loopSchema], default: [] },
  },
  { timestamps: true },
);

businessSchema.index({ user: 1, createdAt: 1 });

export default mongoose.models.Business || mongoose.model("Business", businessSchema);
