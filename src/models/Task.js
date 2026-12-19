import mongoose from "mongoose";

const taskSchema = new mongoose.Schema({
  title: { type: String, required: true },
  notes: { type: String, default: "" },
  project: {
    type: mongoose.Schema.Types.ObjectId,
    ref: "Project",
    required: true,
  },
  milestone: {
    type: mongoose.Schema.Types.ObjectId,
    ref: "ProjectMilestone",
    default: null,
  },
  order: { type: Number, default: 0 },
  scheduledForLater: { type: Boolean, default: false },
  scheduledDate: { type: Date, default: null },
  startMinute: { type: Number, default: null, min: 0, max: 1439 },
  durationMinutes: { type: Number, default: null, min: 5, max: 1440 },
  // Planned span, shown on the timeline (scheduledDate stays the day the
  // task is placed on in the week plan). Both optional.
  startDate: { type: Date, default: null },
  endDate: { type: Date, default: null },
  user: { type: String },
  sessionId: { type: String },
  isTemporary: { type: Boolean, default: false },
  completed: { type: Boolean, default: false },
  parentTask: {
    type: mongoose.Schema.Types.ObjectId,
    ref: "Task",
    default: null,
  },
  createdAt: { type: Date, default: Date.now },

  // Operations (planning). A task of an area (`project`), optionally of one
  // of its projects (`milestone`). Its time as three guesses, how fast it
  // could go if rushed, the tasks it waits on (same area), when it was
  // started (in progress = started and not completed), the topic of the
  // area's standing work it belongs to (definition, legal…; see
  // src/lib/business/topics.js), a link out, the Inbox idea it came from,
  // and the classic business work item it was moved from.
  // Same shape as BusinessWorkItem's estimate (no import: tests load this file as text).
  estimate: {
    type: new mongoose.Schema(
      {
        optimistic: { type: Number, min: 0, max: 400 },
        likely: { type: Number, min: 0, max: 400 },
        pessimistic: { type: Number, min: 0, max: 400 },
      },
      { _id: false },
    ),
    default: null,
  },
  crash: {
    type: new mongoose.Schema(
      { hours: { type: Number, min: 0, max: 400 }, cost: { type: Number, min: 0, max: 1e7, default: null } },
      { _id: false },
    ),
    default: null,
  },
  waitsOn: { type: [{ type: mongoose.Schema.Types.ObjectId, ref: "Task" }], default: [] },
  startedAt: { type: Date, default: null },
  topic: { type: String, default: null },
  link: {
    type: new mongoose.Schema({ label: { type: String, maxlength: 60 }, href: { type: String, maxlength: 300 } }, { _id: false }),
    default: null,
  },
  idea: { type: String, default: null },
  movedFrom: { type: mongoose.Schema.Types.ObjectId, default: null },
});

taskSchema.index({ user: 1, project: 1 });

export default mongoose.models.Task || mongoose.model("Task", taskSchema);
