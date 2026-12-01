import express, { type RequestHandler } from "express";
import asyncHandler from "../../lib/asyncHandler.js";
import verifyToken from "../../middleware/auth.js";
import demoGuard from "../../middleware/demoGuard.js";
import {
  changePassword,
  getUser,
  login,
  logoutAll,
  register,
} from "./auth.controller.js";

export type AuthRouterLimiters = {
  /** Per-IP limiter shared by login/register. */
  auth: RequestHandler;
  /** Per-IP account-creation limiter. */
  register?: RequestHandler;
  /** Per-account failed-login limiter. */
  loginAccount?: RequestHandler;
  /** Per-user write limiter (password change). */
  userWrites?: RequestHandler;
};

const pass: RequestHandler = (_req, _res, next) => next();

export const createAuthRouter = (limiters: AuthRouterLimiters | RequestHandler) => {
  const resolved: AuthRouterLimiters =
    typeof limiters === "function" ? { auth: limiters } : limiters;
  const router = express.Router();

  router.post("/login", resolved.auth, resolved.loginAccount ?? pass, asyncHandler(login));
  router.post("/register", resolved.auth, resolved.register ?? pass, asyncHandler(register));
  router.get("/verify-token", verifyToken, asyncHandler(getUser));
  router.get("/me", verifyToken, asyncHandler(getUser));
  router.post(
    "/password",
    resolved.auth,
    verifyToken,
    demoGuard,
    resolved.userWrites ?? pass,
    asyncHandler(changePassword),
  );
  router.post("/logout-all", verifyToken, demoGuard, asyncHandler(logoutAll));

  return router;
};
