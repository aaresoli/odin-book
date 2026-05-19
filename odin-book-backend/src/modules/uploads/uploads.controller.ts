import type { Request, Response } from "express";
import { createUploadSignature } from "../../lib/upload.js";

export const signUpload = (req: Request, res: Response): void => {
  const {
    folder = "social_media",
    publicId = `${req.user.id}-${Date.now()}`,
    resourceType = "image",
    timestamp = Math.round(Date.now() / 1000),
  } = req.body as {
    folder?: string;
    publicId?: string;
    resourceType?: string;
    timestamp?: number;
  };

  const signedPayload = createUploadSignature({
    folder,
    publicId,
    resourceType,
    timestamp,
  });

  res.json(signedPayload);
};
