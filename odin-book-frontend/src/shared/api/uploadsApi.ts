import { authenticatedFetch } from "./authenticatedFetch";
import type { MediaItem } from "../types";

interface UploadSignature {
  signature: string;
  apiKey: string;
  cloudName: string;
  timestamp: number;
  folder: string;
  publicId: string;
  resourceType: string;
}

const getResourceType = (file: File): "image" | "video" =>
  file.type.startsWith("video/") ? "video" : "image";

export const uploadFilesToCloudinary = async (files: File[]): Promise<MediaItem[]> => {
  const uploadedMedia: MediaItem[] = [];

  for (const file of files) {
    const resourceType = getResourceType(file);
    const timestamp = Math.round(Date.now() / 1000);
    const publicId = `${resourceType}-${timestamp}-${crypto.randomUUID()}`;
    const signature = await authenticatedFetch<UploadSignature>("/api/uploads/sign", {
      method: "POST",
      body: { folder: "social_media", publicId, resourceType, timestamp },
    });

    const formData = new FormData();
    formData.append("file", file);
    formData.append("api_key", signature.apiKey);
    formData.append("timestamp", String(signature.timestamp));
    formData.append("signature", signature.signature);
    formData.append("folder", signature.folder);
    formData.append("public_id", signature.publicId);

    const response = await fetch(
      `https://api.cloudinary.com/v1_1/${signature.cloudName}/${resourceType}/upload`,
      { method: "POST", body: formData },
    );

    if (!response.ok) {
      throw new Error("Failed to upload media");
    }

    const result = (await response.json()) as { secure_url: string; public_id: string };
    uploadedMedia.push({
      url: result.secure_url,
      urlPublicId: result.public_id,
      type: resourceType === "video" ? "VIDEO" : "IMAGE",
    });
  }

  return uploadedMedia;
};
