import express, { type Request, type Response } from "express";
import { updateProfileSchema } from "../../../../shared/schemas/users.js";
import asyncHandler from "../../lib/asyncHandler.js";
import { rejectMultipart } from "../../lib/media.js";
import { assertNotDemo } from "../../middleware/demoGuard.js";
import validate, { getValidated } from "../../middleware/validate.js";
import { updateProfile } from "./profile.service.js";

const updateProfileHandler = async (req: Request, res: Response): Promise<void> => {
  assertNotDemo(req); // also blocked at the router level (D13)
  const input = getValidated(res, "body", updateProfileSchema);
  res.json(await updateProfile(req.user.id, input));
};

/**
 * Mounted at `/api/user` before the users router. `PATCH /me` and the legacy `POST /edit`
 * (JSON only; multipart → 415) share one handler.
 */
const router = express.Router();
const chain = [rejectMultipart, validate(updateProfileSchema), asyncHandler(updateProfileHandler)];
router.patch("/me", ...chain);
router.post("/edit", ...chain);

export default router;
