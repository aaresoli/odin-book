import express, { type RequestHandler } from "express";
import asyncHandler from "../../lib/asyncHandler.js";
import validate from "../../middleware/validate.js";
import { signUploadHandler, signUploadSchema } from "./uploads.controller.js";

export const createUploadsRouter = (uploadLimiter: RequestHandler) => {
  const router = express.Router();

  router.use(uploadLimiter);
  router.post("/sign", validate(signUploadSchema), asyncHandler(signUploadHandler));

  return router;
};
