import type { Request, Response } from "express";
import { z } from "zod";
import { signUpload } from "../../lib/media.js";
import { assertNotDemo } from "../../middleware/demoGuard.js";
import { getValidated } from "../../middleware/validate.js";

/** `POST /api/uploads/sign` body. Anything else the client sends (folder, publicId…) is ignored. */
export const signUploadSchema = z.object({
  purpose: z.enum(["post", "avatar", "banner"]),
  resourceType: z.enum(["image", "video"]).default("image"),
});

/** `POST /api/uploads/sign` → `{ uploadUrl, resourceType, fields }` (see `lib/media.ts`). */
export const signUploadHandler = (req: Request, res: Response): void => {
  assertNotDemo(req, "The demo account can't upload media");
  const { purpose, resourceType } = getValidated(res, "body", signUploadSchema);
  res.json(signUpload(req.user.id, purpose, resourceType));
};
