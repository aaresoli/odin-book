import multer from "multer";
import type { UploadApiResponse } from "cloudinary";
import cloudinary from "../config/cloudinary.js";

const upload = multer({ storage: multer.memoryStorage() });

export const postMediaUpload = upload.array("media", 4);

export const profileMediaUpload = upload.fields([
  { name: "avatar", maxCount: 1 },
  { name: "banner", maxCount: 1 },
]);

export const uploadMediaFromBuffer = (
  file: Express.Multer.File,
  folder: string,
): Promise<UploadApiResponse> => {
  const resourceType = file.mimetype.startsWith("video/") ? "video" : "image";
  const fileStr = `data:${file.mimetype};base64,${file.buffer.toString("base64")}`;
  return cloudinary.uploader.upload(fileStr, {
    folder,
    resource_type: resourceType,
  });
};

interface UploadSignatureArgs {
  folder: string;
  publicId: string;
  resourceType: string;
  timestamp: number;
}

export const createUploadSignature = ({
  folder,
  publicId,
  resourceType,
  timestamp,
}: UploadSignatureArgs) => {
  const paramsToSign = {
    folder,
    public_id: publicId,
    resource_type: resourceType,
    timestamp,
  };

  return {
    signature: cloudinary.utils.api_sign_request(
      paramsToSign,
      process.env.CLOUDINARY_API_SECRET as string,
    ),
    apiKey: process.env.CLOUDINARY_API_KEY,
    cloudName: process.env.CLOUDINARY_CLOUD_NAME,
    timestamp,
    folder,
    publicId,
    resourceType,
  };
};

export default upload;
