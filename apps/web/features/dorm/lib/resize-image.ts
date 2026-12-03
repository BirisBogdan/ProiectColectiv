// Photos for maintenance reports (TODO-53) are shrunk and re-encoded in the browser before
// upload. RULE (CLAUDE.md §5): a photo never leaves the phone as the original file. Drawing it
// on a canvas and encoding a new JPEG keeps only the pixels, so the EXIF block (GPS location,
// phone model, time) is dropped; nothing from the original file is copied across. Do not
// "optimise" this by uploading the original when it is already small: that would keep EXIF.

export const MAX_PHOTO_SIDE = 1600;
export const JPEG_QUALITY = 0.85;

/** The size that fits within max × max, keeping the ratio; never upscales. */
export function fitWithin(
  width: number,
  height: number,
  max = MAX_PHOTO_SIDE,
): { width: number; height: number } {
  if (width <= 0 || height <= 0) return { width: 0, height: 0 };
  const scale = Math.min(1, max / Math.max(width, height));
  return {
    width: Math.max(1, Math.round(width * scale)),
    height: Math.max(1, Math.round(height * scale)),
  };
}

/** Resizes the image to at most 1600 px on its longest side and returns a fresh JPEG. */
export async function resizeImage(file: Blob, max = MAX_PHOTO_SIDE): Promise<Blob> {
  // "from-image" applies the EXIF rotation to the pixels, so the photo stays upright after
  // the EXIF block (which held the rotation) is gone.
  const bitmap = await createImageBitmap(file, { imageOrientation: "from-image" });
  try {
    const { width, height } = fitWithin(bitmap.width, bitmap.height, max);
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext("2d");
    if (!context) throw new Error("Canvas 2D is not available");
    context.drawImage(bitmap, 0, 0, width, height);
    return await new Promise<Blob>((resolve, reject) =>
      canvas.toBlob(
        (blob) => (blob ? resolve(blob) : reject(new Error("Could not encode the photo"))),
        "image/jpeg",
        JPEG_QUALITY,
      ),
    );
  } finally {
    bitmap.close();
  }
}
