import type { UploadPurpose, UploadSignResponse } from "@shared/types";
import { ApiError } from "./ApiError";
import { apiFetch } from "./authenticatedFetch";
import { preparePhotoUpload } from "./preparePhotoUpload";

/**
 * Cloudinary signed direct uploads (D2, PLAN.md §3 "Uploads").
 *
 * 1. `POST /api/uploads/sign { purpose, resourceType }` → `{ uploadUrl, fields }`. The server picks
 *    the asset's location (`public_id`), so the client never chooses a folder or name.
 * 2. POST multipart to `uploadUrl` with `file` plus **every** `fields` entry, unchanged.
 * 3. Send the returned `public_id` back to the API (`publicId`), never the URL.
 *
 * Failures reject with an `ApiError`: the sign step's own errors (`uploads_disabled` 503,
 * `demo_read_only` 403, …), `aborted` when the signal fires, `network_error`, or `bad_request` with
 * Cloudinary's message when Cloudinary refuses the file.
 */

export type ResourceType = "image" | "video";

/** What the server accepts per resource type (`allowed_formats` in `lib/media.ts`). */
export const ACCEPTED_UPLOAD_TYPES = {
  image: ["image/jpeg", "image/png", "image/webp", "image/gif", "image/avif", "image/heic"],
  video: ["video/mp4", "video/webm", "video/quicktime"],
} as const;

/** Client-side size limits (Cloudinary free plan: 10 MB images, 100 MB videos). */
export const MAX_UPLOAD_BYTES: Record<ResourceType, number> = {
  image: 10 * 1024 * 1024,
  video: 100 * 1024 * 1024,
};

export const resourceTypeOf = (file: File): ResourceType => (file.type.startsWith("video/") ? "video" : "image");

/** A human-readable reason the file can't be uploaded, or `null` if it's fine. */
export const validateUploadFile = (file: File, { allowVideo = true } = {}): string | null => {
  const kind = resourceTypeOf(file);
  if (kind === "video" && !allowVideo) return `${file.name}: videos aren't allowed here.`;
  const accepted: readonly string[] = ACCEPTED_UPLOAD_TYPES[kind];
  if (!accepted.includes(file.type)) {
    return `${file.name}: unsupported file type. Use JPG, PNG, WebP, GIF${allowVideo ? ", MP4, WebM or MOV" : ""}.`;
  }
  if (file.size > MAX_UPLOAD_BYTES[kind]) {
    return `${file.name} is too large (max ${MAX_UPLOAD_BYTES[kind] / (1024 * 1024)} MB).`;
  }
  return null;
};

export interface UploadedAsset {
  publicId: string;
  resourceType: ResourceType;
  /** Cloudinary delivery URL (only for local previews; the API builds its own). */
  url: string;
  width?: number;
  height?: number;
}

export interface UploadOptions {
  purpose: UploadPurpose;
  signal?: AbortSignal;
  /** 0–1 */
  onProgress?: (fraction: number) => void;
}

export const signUpload = (purpose: UploadPurpose, resourceType: ResourceType, signal?: AbortSignal) =>
  apiFetch<UploadSignResponse>("/api/uploads/sign", {
    method: "POST",
    body: { purpose, resourceType },
    signal,
  });

interface CloudinaryResponse {
  public_id?: string;
  secure_url?: string;
  width?: number;
  height?: number;
  error?: { message?: string };
}

const positiveInt = (value: unknown): number | undefined =>
  typeof value === "number" && Number.isInteger(value) && value > 0 ? value : undefined;

/** POSTs the file to Cloudinary with XHR (fetch has no upload progress). */
const postToCloudinary = (
  uploadUrl: string,
  form: FormData,
  { signal, onProgress }: Pick<UploadOptions, "signal" | "onProgress">,
): Promise<CloudinaryResponse> =>
  new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(new ApiError({ status: 0, code: "aborted", message: "Upload cancelled" }));
      return;
    }
    const xhr = new XMLHttpRequest();
    const onAbort = () => xhr.abort();
    signal?.addEventListener("abort", onAbort, { once: true });
    const cleanup = () => signal?.removeEventListener("abort", onAbort);

    xhr.open("POST", uploadUrl);
    xhr.responseType = "text";
    xhr.upload.onprogress = (event) => {
      if (event.lengthComputable) onProgress?.(Math.min(1, event.loaded / event.total));
    };
    xhr.onload = () => {
      cleanup();
      let body: CloudinaryResponse = {};
      try {
        body = JSON.parse(xhr.responseText || "{}") as CloudinaryResponse;
      } catch {
        // fall through with an empty body
      }
      if (xhr.status >= 200 && xhr.status < 300 && body.public_id) {
        onProgress?.(1);
        resolve(body);
        return;
      }
      reject(
        new ApiError({
          status: xhr.status || 0,
          code: "bad_request",
          message: body.error?.message ? `Upload failed: ${body.error.message}` : "Upload failed. Please try again.",
        }),
      );
    };
    xhr.onerror = () => {
      cleanup();
      reject(new ApiError({ status: 0, code: "network_error", message: "Upload failed. Check your connection." }));
    };
    xhr.onabort = () => {
      cleanup();
      reject(new ApiError({ status: 0, code: "aborted", message: "Upload cancelled" }));
    };
    xhr.send(form);
  });

/** Signs and uploads one file. */
export const uploadFile = async (
  file: File,
  { purpose, signal, onProgress }: UploadOptions,
): Promise<UploadedAsset> => {
  const resourceType = resourceTypeOf(file);
  const signed = await signUpload(purpose, resourceType, signal);
  const outgoingFile = signal?.aborted ? file : await preparePhotoUpload(file, purpose);
  const form = new FormData();
  for (const [key, value] of Object.entries(signed.fields)) form.append(key, value);
  form.append("file", outgoingFile);
  const result = await postToCloudinary(signed.uploadUrl, form, { signal, onProgress });
  return {
    publicId: result.public_id as string,
    resourceType: signed.resourceType,
    url: result.secure_url ?? "",
    width: positiveInt(result.width),
    height: positiveInt(result.height),
  };
};

/**
 * Reusable entry point for every upload purpose (post media, avatar, banner):
 * `uploadToCloudinary(file, "avatar", { signal, onProgress })` → `{ publicId, width, height, … }`.
 * Validate first with `validateUploadFile(file, { allowVideo: purpose === "post" })`.
 */
export const uploadToCloudinary = (
  file: File,
  purpose: UploadPurpose,
  options: Omit<UploadOptions, "purpose"> = {},
): Promise<UploadedAsset> => uploadFile(file, { ...options, purpose });
