import mongoose from "mongoose";

// A key another app uses to read this user's data, server to server (today:
// Movez Studio reading saved posts and Instagram bookmarks as inspiration).
// Only a SHA-256 hash of the key is kept; the key itself is shown once.
// One active key per (user, integration): making a new one revokes the old.
const integrationKeySchema = new mongoose.Schema(
  {
    user: { type: String, required: true, index: true },
    integration: { type: String, required: true, maxlength: 40 },
    name: { type: String, required: true, maxlength: 80 },
    scope: { type: String, required: true, maxlength: 60 },
    hash: { type: String, required: true, unique: true },
    // The first characters of the key ("pd_Ab12Cd"), so the user can tell keys apart.
    prefix: { type: String, required: true, maxlength: 16 },
    lastUsedAt: { type: Date, default: null },
    revokedAt: { type: Date, default: null },
  },
  { timestamps: true },
);

integrationKeySchema.index({ user: 1, integration: 1, revokedAt: 1 });

export default mongoose.models.IntegrationKey ||
  mongoose.model("IntegrationKey", integrationKeySchema);
