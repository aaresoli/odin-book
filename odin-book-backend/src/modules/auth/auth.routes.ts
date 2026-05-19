import express, { type RequestHandler } from "express";
import verifyToken from "../../middleware/auth.js";
import asyncHandler from "../../lib/asyncHandler.js";
import { getUser, login, register } from "./auth.controller.js";

export const createAuthRouter = (authLimiter: RequestHandler) => {
  const router = express.Router();

  router.post("/login", authLimiter, asyncHandler(login));
  router.post("/register", authLimiter, asyncHandler(register));
  router.get("/verify-token", verifyToken, asyncHandler(getUser));

  return router;
};
