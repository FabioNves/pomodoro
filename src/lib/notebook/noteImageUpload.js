// Browser only: an image pasted, dropped or picked into a note is shrunk
// (longest side 1600 px, WebP or JPEG) and uploaded as a note file. GIFs stay
// as they are so they keep moving. → the file id.

import { uploadFile } from "./postUpload";

const MAX_SIDE = 1600;
const KEEP_BELOW = 400 * 1024;

async function encode(canvas, type, quality) {
  return new Promise((resolve) => canvas.toBlob(resolve, type, quality));
}

export async function shrinkImage(file) {
  if (file.type === "image/gif") return file;
  try {
    const bitmap = await createImageBitmap(file);
    const scale = Math.min(1, MAX_SIDE / Math.max(bitmap.width, bitmap.height));
    if (scale === 1 && file.size <= KEEP_BELOW) return file;
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(bitmap.width * scale));
    canvas.height = Math.max(1, Math.round(bitmap.height * scale));
    canvas.getContext("2d").drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    bitmap.close?.();
    // Browsers without WebP encoding hand back a PNG: then JPEG.
    let blob = await encode(canvas, "image/webp", 0.85);
    if (!blob || blob.type !== "image/webp") blob = await encode(canvas, "image/jpeg", 0.85);
    return blob && blob.size < file.size ? blob : file;
  } catch {
    return file; // a format the browser cannot draw (HEIC…): sent as it is
  }
}

export async function uploadNoteImage(file) {
  const small = await shrinkImage(file);
  const base = (file.name || "pasted-image").replace(/\.[a-z0-9]+$/i, "");
  const ext = small.type === "image/webp" ? "webp" : small.type === "image/jpeg" ? "jpg" : (file.name || "").split(".").pop() || "png";
  return uploadFile(small, { name: `${base}.${ext}`, mime: small.type || file.type, use: "note" });
}
