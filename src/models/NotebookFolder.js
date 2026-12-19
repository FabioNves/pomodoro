import mongoose from "mongoose";

// A folder in the notebook. Folders nest through `parent`; documents point
// at the folder they live in (see NotebookDocument).
const notebookFolderSchema = new mongoose.Schema(
  {
    user: { type: String, required: true, index: true },
    name: { type: String, required: true, trim: true, maxlength: 120 },
    parent: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "NotebookFolder",
      default: null,
    },
    order: { type: Number, default: 0 },
    // The Planner project (area) this folder belongs to: every area gets one
    // automatically, named after it (src/lib/notebook/areaFolders.js).
    area: { type: String, default: null },
    // The icon colour the user picked (src/lib/notebook/folderColors.js), and
    // for an area's folder the area's Planner colour, used until one is picked.
    color: { type: String, default: null },
    areaColor: { type: String, default: null },
  },
  { timestamps: true },
);

notebookFolderSchema.index({ user: 1, parent: 1, order: 1 });
notebookFolderSchema.index({ user: 1, area: 1 }, { unique: true, partialFilterExpression: { area: { $type: "string" } } });

export default mongoose.models.NotebookFolder ||
  mongoose.model("NotebookFolder", notebookFolderSchema);
