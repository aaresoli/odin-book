import { ApiError } from "../../../shared/api/ApiError";
import { signProfileUpload, type ProfileImagePurpose } from "./usersApi";

/** Largest avatar/banner the picker accepts (Cloudinary's free-plan image limit is 10 MB). */
export const MAX_PROFILE_IMAGE_BYTES = 5 * 1024 * 1024;
export const PROFILE_IMAGE_TYPES = ["image/jpeg", "image/png", "image/webp", "image/gif"] as const;

/** Client-side check before uploading; returns an error message or `null`. */
export const validateProfileImage = (file: File): string | null => {
  if (!(PROFILE_IMAGE_TYPES as readonly string[]).includes(file.type)) {
    return "Choose a JPEG, PNG, WebP or GIF image.";
  }
  if (file.size > MAX_PROFILE_IMAGE_BYTES) return "Images must be 5 MB or smaller.";
  return null;
};

/**
 * Signed direct upload of an avatar or banner (D2): sign with the API, POST the file plus every
 * signed field unchanged to Cloudinary, and return the `public_id` to send to `PATCH /api/user/me`.
 * Rejects with the API's `ApiError` (e.g. `uploads_disabled`, `demo_read_only`) or an upload error.
 */
export const uploadProfileImage = async (
  file: File,
  purpose: ProfileImagePurpose,
  signal?: AbortSignal,
): Promise<string> => {
  const { uploadUrl, fields } = await signProfileUpload(purpose);
  const form = new FormData();
  for (const [key, value] of Object.entries(fields)) form.append(key, value);
  form.append("file", file);

  let response: Response;
  try {
    response = await fetch(uploadUrl, { method: "POST", body: form, signal });
  } catch {
    if (signal?.aborted) throw new ApiError({ status: 0, code: "aborted", message: "Upload cancelled" });
    throw new ApiError({
      status: 0,
      code: "network_error",
      message: "Couldn't upload the image. Check your connection and try again.",
    });
  }
  const result = (await response.json().catch(() => null)) as { public_id?: string; error?: { message?: string } } | null;
  if (!response.ok || !result?.public_id) {
    throw new ApiError({
      status: response.status,
      code: "bad_request",
      message: result?.error?.message ? `Upload failed: ${result.error.message}` : "Couldn't upload the image.",
    });
  }
  return result.public_id;
};
