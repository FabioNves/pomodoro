import mongoose from "mongoose";

// A file behind a saved post (the media itself or its thumbnail). The bytes
// arrive in NotebookPostChunk documents of `chunkSize` bytes each, one request
// at a time; the file is `complete` once every chunk has arrived. With R2
// configured they then move to the bucket (storage "r2") and the chunks go.
const notebookPostFileSchema = new mongoose.Schema(
  {
    user: { type: String, required: true, index: true },
    name: { type: String, default: "", trim: true, maxlength: 255 },
    mime: { type: String, required: true, maxlength: 100 },
    size: { type: Number, required: true, min: 0 },
    chunkSize: { type: Number, required: true },
    chunkCount: { type: Number, required: true },
    received: { type: Number, default: 0 },
    complete: { type: Boolean, default: false },
    // Where the bytes are: "db" (NotebookPostChunk documents) or "r2" (the
    // object `key` in the POMODRIVE_R2_BUCKET bucket, once the upload is complete).
    storage: { type: String, enum: ["db", "r2"], default: "db" },
    key: { type: String, default: "" },
    // "post": a saved post's media; "note": an image pasted into a note (the
    // note's HTML holds <img data-nb-file="id">, see src/lib/notebook/noteImages.js).
    use: { type: String, enum: ["post", "note"], default: "post" },
  },
  { timestamps: true },
);

notebookPostFileSchema.index({ user: 1, complete: 1, createdAt: 1 });

export default mongoose.models.NotebookPostFile ||
  mongoose.model("NotebookPostFile", notebookPostFileSchema);
