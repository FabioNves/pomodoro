import mongoose from "mongoose";

// Whether Movez Studio may read this account's saved posts and Instagram
// bookmarks (Settings → Connections). Studio signs in through the Movez hub
// with the Studio user's email (no key): the account with that email, or one
// listing it in `studioEmails`, is read while `enabled` is on.
const studioConnectionSchema = new mongoose.Schema(
  {
    user: { type: String, required: true, unique: true, index: true },
    enabled: { type: Boolean, default: false },
    // Extra Studio emails allowed besides the account's own (lower case, max 3).
    studioEmails: { type: [String], default: [] },
    lastReadAt: { type: Date, default: null },
  },
  { timestamps: true },
);

studioConnectionSchema.index({ studioEmails: 1 });

export default mongoose.models.StudioConnection ||
  mongoose.model("StudioConnection", studioConnectionSchema);
