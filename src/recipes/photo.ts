// Photos are compressed in the browser before they are sent (BR-REC-07): at most 1200 px on the
// longest side and at most 300 KB, as WebP where the browser can make it, otherwise JPEG.
// iPhones hand HEIC photos to a web page as JPEG, so those work too.

export const MAX_SIDE = 1200;
export const TARGET_BYTES = 300 * 1024;

export interface CompressedPhoto {
  /** Base64 without the data: prefix, as the server expects it. */
  data: string;
  /** data: URL for an immediate preview. */
  preview: string;
  bytes: number;
}

function toBlob(canvas: HTMLCanvasElement, type: string, quality: number) {
  return new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, type, quality));
}

function readAsDataUrl(blob: Blob) {
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });
}

async function loadImage(file: Blob): Promise<{ source: CanvasImageSource; width: number; height: number; close: () => void }> {
  if (typeof createImageBitmap === "function") {
    try {
      const bitmap = await createImageBitmap(file);
      return { source: bitmap, width: bitmap.width, height: bitmap.height, close: () => bitmap.close() };
    } catch {
      // Fall back to an <img> below.
    }
  }
  const url = URL.createObjectURL(file);
  const image = new Image();
  try {
    await new Promise<void>((resolve, reject) => {
      image.onload = () => resolve();
      image.onerror = () => reject(new Error("load"));
      image.src = url;
    });
  } catch {
    URL.revokeObjectURL(url);
    throw new Error("Deze foto kon niet gelezen worden. Kies een JPEG-, PNG- of HEIC-foto.");
  }
  return { source: image, width: image.naturalWidth, height: image.naturalHeight, close: () => URL.revokeObjectURL(url) };
}

/** Fits width × height within maxSide, keeping the aspect ratio. */
export function fitWithin(width: number, height: number, maxSide: number) {
  const scale = Math.min(1, maxSide / Math.max(width, height));
  return { width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale)) };
}

export async function compressPhoto(file: Blob, { sides = [MAX_SIDE, 900, 700], targetBytes = TARGET_BYTES, jpegOnly = false } = {}): Promise<CompressedPhoto & { type: string }> {
  if (!file.type.startsWith("image/")) throw new Error("Kies een foto.");
  const image = await loadImage(file);
  try {
    for (const maxSide of sides) {
      const size = fitWithin(image.width, image.height, maxSide);
      const canvas = document.createElement("canvas");
      canvas.width = size.width;
      canvas.height = size.height;
      const context = canvas.getContext("2d");
      if (!context) throw new Error("Deze browser kan geen foto's verkleinen.");
      context.drawImage(image.source, 0, 0, size.width, size.height);
      for (const quality of [0.82, 0.72, 0.6]) {
        // Safari without WebP encoding returns a PNG for image/webp: then use JPEG.
        let blob = jpegOnly ? null : await toBlob(canvas, "image/webp", quality);
        if (!blob || blob.type !== "image/webp") blob = await toBlob(canvas, "image/jpeg", quality);
        if (!blob) continue;
        if (blob.size <= targetBytes) {
          const preview = await readAsDataUrl(blob);
          return { data: preview.slice(preview.indexOf(",") + 1), preview, bytes: blob.size, type: blob.type };
        }
      }
    }
  } finally {
    image.close();
  }
  throw new Error("Deze foto kon niet klein genoeg gemaakt worden.");
}

/**
 * A screenshot for the AI import: larger than a recipe photo, so small text stays readable
 * (at most 2000 px and 1 MB; the server accepts 1.2 MB). Only sent to Gemini, never stored.
 */
export const compressScreenshot = (file: Blob) => compressPhoto(file, { sides: [2000, 1600, 1280], targetBytes: 1024 * 1024 });

/**
 * The stored photo of a recipe, to give a copy of it to another recipe (a healthier variant gets
 * the photo of the original). It is already compressed, so it is sent as it is; null when it
 * cannot be fetched (the copy then simply has no photo).
 */
export async function copyStoredPhoto(url: string): Promise<CompressedPhoto | null> {
  try {
    const response = await fetch(url);
    if (!response.ok) return null;
    const blob = await response.blob();
    if (!/^image\/(jpeg|webp)$/.test(blob.type)) return null;
    const preview = await readAsDataUrl(blob);
    return { data: preview.slice(preview.indexOf(",") + 1), preview, bytes: blob.size };
  } catch {
    return null;
  }
}
