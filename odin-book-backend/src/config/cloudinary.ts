import { v2 as cloudinary } from "cloudinary";

export interface CloudinaryCredentials {
  cloudName: string;
  apiKey: string;
  apiSecret: string;
}

/** Placeholder values from old `.env.example` copies (e.g. `your-cloud-name`) count as unset. */
const PLACEHOLDER = /^your[-_]/i;

const read = (name: string): string | undefined => {
  const value = process.env[name]?.trim();
  return value && !PLACEHOLDER.test(value) ? value : undefined;
};

/**
 * Cloudinary credentials from the environment, or `null` when any is missing (uploads are then
 * disabled: signing returns 503 `uploads_disabled`). Read on every call so tests can toggle them.
 */
export const getCloudinaryCredentials = (): CloudinaryCredentials | null => {
  const cloudName = read("CLOUDINARY_CLOUD_NAME");
  const apiKey = read("CLOUDINARY_API_KEY");
  const apiSecret = read("CLOUDINARY_API_SECRET");
  if (!cloudName || !apiKey || !apiSecret) return null;
  return { cloudName, apiKey, apiSecret };
};

/** The SDK configured with the current credentials, or `null` when Cloudinary is not configured. */
export const getConfiguredCloudinary = (): typeof cloudinary | null => {
  const credentials = getCloudinaryCredentials();
  if (!credentials) return null;
  cloudinary.config({
    cloud_name: credentials.cloudName,
    api_key: credentials.apiKey,
    api_secret: credentials.apiSecret,
    secure: true,
  });
  return cloudinary;
};

getConfiguredCloudinary();

export default cloudinary;
