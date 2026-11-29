// Moves saved-post files from MongoDB chunks to the R2 bucket, once R2 is set
// up (POMODRIVE_R2_* env vars). Dry run by default: it only counts.
//
//   node --env-file=.env.local scripts/move-post-files-to-r2.mjs            # dry run
//   node --env-file=.env.local scripts/move-post-files-to-r2.mjs --apply    # move
//   … --apply --limit=200                                                   # a batch
//
// For each complete file still in the database: upload its chunks to
// posts/<user>/<uuid>, check the size R2 reports, switch the record to
// storage "r2", then delete the chunks. A file that fails stays in the
// database and keeps working. Safe to stop and run again: it only picks
// files not moved yet, and an object whose record was not switched is deleted.

import { Readable } from "stream";
import mongoose from "mongoose";
import { connectToDB } from "../src/lib/db.js";
import { r2Config, objectKey, putObject, deleteObjects } from "../src/lib/notebook/r2.js";

const apply = process.argv.includes("--apply");
const limitArg = process.argv.find((a) => a.startsWith("--limit="));
const limit = limitArg ? Math.max(1, Number(limitArg.split("=")[1]) || 0) : Infinity;

// The two collections, read loosely (the app's models import path aliases a script cannot resolve).
const File = mongoose.models.NotebookPostFile || mongoose.model("NotebookPostFile", new mongoose.Schema({}, { strict: false, collection: "notebookpostfiles" }));
const Chunk = mongoose.models.NotebookPostChunk || mongoose.model("NotebookPostChunk", new mongoose.Schema({}, { strict: false, collection: "notebookpostchunks" }));

function bytesOf(value) {
  if (Buffer.isBuffer(value)) return value;
  if (value?.buffer) return Buffer.from(value.buffer);
  return Buffer.from(value || []);
}

async function* chunksOf(file) {
  for (let n = 0; n < file.chunkCount; n += 1) {
    const chunk = await Chunk.findOne({ file: file._id, n }).select("data").lean();
    if (!chunk) throw new Error(`chunk ${n} is missing`);
    yield bytesOf(chunk.data);
  }
}

const mb = (n) => `${(n / 1024 / 1024).toFixed(1)} MB`;

async function main() {
  const config = r2Config();
  if (!config) {
    console.error("R2 is not configured: set POMODRIVE_R2_ACCOUNT_ID, POMODRIVE_R2_ACCESS_KEY_ID, POMODRIVE_R2_SECRET_ACCESS_KEY (and POMODRIVE_R2_BUCKET).");
    process.exitCode = 1;
    return;
  }
  await connectToDB();
  const filter = { complete: true, storage: { $ne: "r2" } };
  const [total] = await File.aggregate([{ $match: filter }, { $group: { _id: null, files: { $sum: 1 }, bytes: { $sum: "$size" } } }]);
  console.log(`${total?.files || 0} files (${mb(total?.bytes || 0)}) in the database → bucket "${config.bucket}"${apply ? "" : "  [dry run: add --apply to move]"}`);
  if (!apply || !total) return;

  let moved = 0, failed = 0, bytes = 0;
  const cursor = File.find(filter).sort({ _id: 1 }).lean().cursor();
  for await (const file of cursor) {
    if (moved + failed >= limit) break;
    const key = objectKey(file.user);
    try {
      const size = await putObject(key, Readable.from(chunksOf(file)), file.mime);
      if (size !== file.size) throw new Error(`R2 has ${size} bytes, expected ${file.size}`);
      const switched = await File.updateOne({ _id: file._id, storage: { $ne: "r2" } }, { $set: { storage: "r2", key } });
      if (!switched.modifiedCount) {
        await deleteObjects([key]);
        continue;
      }
      await Chunk.deleteMany({ file: file._id });
      moved += 1;
      bytes += file.size;
      if (moved % 25 === 0) console.log(`  … ${moved} moved (${mb(bytes)})`);
    } catch (error) {
      failed += 1;
      await deleteObjects([key]);
      console.warn(`  kept ${file._id} in the database: ${error.message}`);
    }
  }
  console.log(`Done: ${moved} moved (${mb(bytes)}), ${failed} failed and kept in the database.`);
}

main()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(() => mongoose.disconnect().catch(() => {}));
