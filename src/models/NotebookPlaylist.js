import mongoose from "mongoose";

// A playlist of saved things: posts and Instagram bookmarks belong to any
// number of them (NotebookPost.playlists / NotebookBookmark.playlists), like
// songs. Deleting a playlist only takes it off its members. `legacyFolder`
// is the bookmark folder it was made from, once, by ensurePlaylists(), so the
// migration never runs twice for the same folder. `lastUsedAt` orders the
// chips of the "Save to…" sheet (most recently used first).
const notebookPlaylistSchema = new mongoose.Schema(
  {
    user: { type: String, required: true, index: true },
    name: { type: String, required: true, trim: true, maxlength: 60 },
    order: { type: Number, default: 0 },
    lastUsedAt: { type: Date, default: null },
    legacyFolder: { type: mongoose.Schema.Types.ObjectId, default: null },
  },
  { timestamps: true },
);

notebookPlaylistSchema.index({ user: 1, order: 1 });
notebookPlaylistSchema.index({ user: 1, legacyFolder: 1 });

export default mongoose.models.NotebookPlaylist ||
  mongoose.model("NotebookPlaylist", notebookPlaylistSchema);
