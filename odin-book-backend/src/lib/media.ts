/**
 * Media pipeline (D2, SEC-01, BE-10, BE-29): Cloudinary signed direct uploads.
 *
 * - The server owns every upload's location: `odin-book/<userId>/<purpose>/<uuid>` with
 *   `overwrite=false`, so a client can never write over (or name) someone else's asset.
 * - Clients send back only the `publicId`; the server checks the owner/purpose prefix and builds
 *   the delivery URL itself (client URLs are never stored).
 * - Assets are destroyed only after the DB change committed, best effort, and only when they are
 *   under the owner's prefix (or a legacy server-written location).
 * - GIFs are external Giphy URLs (allow-listed host), never uploaded.
 */
import { randomUUID } from "node:crypto";
import type { MediaType } from "@prisma/client";
import type { NextFunction, Request, Response } from "express";
import { GIPHY_HOSTNAME } from "../../../shared/schemas/posts.js";
import type { UploadPurpose, UploadSignResponse } from "../../../shared/types.js";
import { getCloudinaryCredentials, getConfiguredCloudinary } from "../config/cloudinary.js";
import { AppError } from "./AppError.js";
import logger from "./logger.js";

export const UPLOAD_ROOT = "odin-book";
export const UPLOAD_PURPOSES = ["post", "avatar", "banner"] as const satisfies readonly UploadPurpose[];
export type ResourceType = "image" | "video";

const ALLOWED_FORMATS: Record<ResourceType, string> = {
  image: "jpg,jpeg,png,webp,gif,avif,heic",
  video: "mp4,webm,mov",
};

const UUID = "[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}";
const PUBLIC_ID_PATTERN = new RegExp(`^${UPLOAD_ROOT}/(${UUID})/(post|avatar|banner)/(${UUID})$`, "i");

/** Folder that holds a user's uploads for one purpose. */
export const uploadFolder = (userId: string, purpose: UploadPurpose): string => `${UPLOAD_ROOT}/${userId}/${purpose}`;

/** Throws 503 `uploads_disabled` unless Cloudinary is configured. */
export const requireCloudinary = () => {
  const credentials = getCloudinaryCredentials();
  if (!credentials) throw AppError.uploadsDisabled();
  return credentials;
};

/**
 * Signed parameters for one direct upload. The client POSTs multipart to `uploadUrl` with `file`
 * plus every entry of `fields`, unchanged. Everything that decides where the asset lands is in
 * the signature: `public_id` (folder path + random UUID), `overwrite=false`, `allowed_formats`.
 *
 * The folder is expressed as the `public_id` path (`odin-book/<user>/<purpose>/<uuid>`), which
 * places the asset in that folder and returns the same full id in both Cloudinary folder modes.
 */
export const signUpload = (
  userId: string,
  purpose: UploadPurpose,
  resourceType: ResourceType = "image",
): UploadSignResponse => {
  const credentials = requireCloudinary();
  const cloudinary = getConfiguredCloudinary();
  if (!cloudinary) throw AppError.uploadsDisabled();
  if (resourceType === "video" && purpose !== "post") {
    throw AppError.badRequest("Videos can only be uploaded for posts");
  }

  const params: Record<string, string> = {
    allowed_formats: ALLOWED_FORMATS[resourceType],
    overwrite: "false",
    public_id: `${uploadFolder(userId, purpose)}/${randomUUID()}`,
    timestamp: String(Math.floor(Date.now() / 1000)),
  };
  const signature = cloudinary.utils.api_sign_request(params, credentials.apiSecret);

  return {
    uploadUrl: `https://api.cloudinary.com/v1_1/${encodeURIComponent(credentials.cloudName)}/${resourceType}/upload`,
    resourceType,
    fields: { ...params, api_key: credentials.apiKey, signature },
  };
};

export interface ParsedPublicId {
  userId: string;
  purpose: UploadPurpose;
}

export const parsePublicId = (publicId: string): ParsedPublicId | null => {
  const match = PUBLIC_ID_PATTERN.exec(publicId);
  if (!match) return null;
  return { userId: match[1].toLowerCase(), purpose: match[2].toLowerCase() as UploadPurpose };
};

/**
 * Accepts only ids this server could have signed for `userId` + `purpose`:
 * malformed or wrong purpose → 400 `bad_request`; another user's asset → 403 `forbidden`.
 */
export const assertOwnedPublicId = (publicId: string, userId: string, purpose: UploadPurpose): void => {
  const parsed = parsePublicId(publicId);
  if (!parsed || parsed.purpose !== purpose) {
    throw AppError.badRequest(`Invalid ${purpose} media id`);
  }
  if (parsed.userId !== userId.toLowerCase()) {
    throw AppError.forbidden("You can only use media you uploaded");
  }
};

/** Canonical HTTPS delivery URL for an uploaded asset (never taken from the client). */
export const deliveryUrl = (publicId: string, resourceType: ResourceType): string => {
  const { cloudName } = requireCloudinary();
  const path = publicId.split("/").map(encodeURIComponent).join("/");
  return `https://res.cloudinary.com/${encodeURIComponent(cloudName)}/${resourceType}/upload/${path}`;
};

/** True for `https://<giphy host>/…` URLs (GIFs are hot-linked from Giphy only). */
export const isGiphyUrl = (value: string): boolean => {
  try {
    const url = new URL(value);
    return url.protocol === "https:" && GIPHY_HOSTNAME.test(url.hostname) && !url.username && !url.password;
  } catch {
    return false;
  }
};

/** Legacy server-side upload folders (pre-D2), whose ids were written by the server itself. */
const LEGACY_SERVER_FOLDERS = ["social_media_profile/"];

/**
 * True when `publicId` may be destroyed on behalf of `ownerId`: under the owner's own prefix, or
 * (`allowLegacy`) in a legacy folder the server itself wrote to (profile images only — legacy
 * post media ids could be client-supplied, SEC-01).
 */
export const canDestroy = (publicId: string, ownerId: string, allowLegacy = false): boolean => {
  const parsed = parsePublicId(publicId);
  if (parsed) return parsed.userId === ownerId.toLowerCase();
  return allowLegacy && LEGACY_SERVER_FOLDERS.some((prefix) => publicId.startsWith(prefix));
};

export interface DestroyTarget {
  publicId: string;
  resourceType: ResourceType;
}

/** The assets of `media` that may be destroyed on behalf of `ownerId`, the author of the post they are on. */
export const postMediaTargets = (
  media: ReadonlyArray<{ urlPublicId: string | null; type: MediaType }>,
  ownerId: string,
): DestroyTarget[] =>
  media.flatMap(({ urlPublicId, type }) =>
    urlPublicId && type !== "GIF" && canDestroy(urlPublicId, ownerId)
      ? [{ publicId: urlPublicId, resourceType: type === "VIDEO" ? ("video" as const) : ("image" as const) }]
      : [],
  );

/** Best-effort destroy after commit. Never throws; failures are logged. */
export const destroyAssets = async (targets: readonly DestroyTarget[]): Promise<void> => {
  if (targets.length === 0) return;
  const cloudinary = getConfiguredCloudinary();
  if (!cloudinary) return;
  const results = await Promise.allSettled(
    targets.map((target) =>
      cloudinary.uploader.destroy(target.publicId, { resource_type: target.resourceType, invalidate: true }),
    ),
  );
  results.forEach((result, index) => {
    if (result.status === "rejected") {
      logger.warn({ err: result.reason, publicId: targets[index].publicId }, "Cloudinary destroy failed");
    }
  });
};

const pendingDestroys = new Set<Promise<void>>();

/** {@link destroyAssets} without making the response wait for Cloudinary (whose SDK allows 60 s). */
export const destroyAssetsInBackground = (targets: readonly DestroyTarget[]): void => {
  const task: Promise<void> = destroyAssets(targets)
    .catch((error: unknown) => logger.warn({ err: error }, "Cloudinary destroy failed"))
    .finally(() => pendingDestroys.delete(task));
  pendingDestroys.add(task);
};

/** Graceful shutdown: resolves once the background destroys started so far have finished. */
export const waitForPendingDestroys = async (): Promise<void> => {
  await Promise.all(pendingDestroys);
};

/**
 * Rejects `multipart/form-data` bodies with 415 (SEC-07): media is uploaded straight to
 * Cloudinary, so JSON endpoints never parse files.
 */
export const rejectMultipart = (req: Request, _res: Response, next: NextFunction): void => {
  if (req.is("multipart/form-data")) {
    next(AppError.unsupportedMediaType("Send JSON; upload media with POST /api/uploads/sign first"));
    return;
  }
  next();
};
