import type { UploadPurpose } from "@shared/types";

const LARGE_JPEG_BYTES = 512 * 1024;
const MAX_PHOTO_EDGE: Record<UploadPurpose, number> = { avatar: 1024, banner: 2048, post: 2560 };

/** Shrinks large photos before the direct upload to Cloudinary. */
export async function preparePhotoUpload(file: File, purpose: UploadPurpose): Promise<File> {
  if (file.type !== "image/jpeg" || file.size < LARGE_JPEG_BYTES || typeof createImageBitmap !== "function") {
    return file;
  }

  let bitmap: ImageBitmap | undefined;
  try {
    bitmap = await createImageBitmap(file, { imageOrientation: "from-image" });
    const scale = Math.min(1, MAX_PHOTO_EDGE[purpose] / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(bitmap.width * scale));
    canvas.height = Math.max(1, Math.round(bitmap.height * scale));
    const context = canvas.getContext("2d");
    if (!context) return file;
    context.imageSmoothingQuality = "high";
    context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    const jpeg = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/jpeg", 0.88));
    // Skip a lossy re-encode if it yields only a small bandwidth saving.
    if (!jpeg || jpeg.type !== file.type || jpeg.size === 0 || jpeg.size >= file.size * 0.9) return file;
    return new File([jpeg], file.name, { type: file.type, lastModified: file.lastModified });
  } catch {
    // Older browsers and failed decodes can still upload the original file.
    return file;
  } finally {
    bitmap?.close();
  }
}
