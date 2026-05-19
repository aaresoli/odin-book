import express, { type RequestHandler } from "express";
import verifyToken from "../../middleware/auth.js";
import { signUpload } from "./uploads.controller.js";

export const createUploadsRouter = (uploadLimiter: RequestHandler) => {
  const router = express.Router();

  router.use(uploadLimiter);
  router.use(verifyToken);
  router.post("/sign", signUpload);

  return router;
};
