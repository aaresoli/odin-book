import express, { type RequestHandler } from "express";
import { createAuthRouter } from "../modules/auth/auth.routes.js";
import messagesRoutes from "../modules/messages/messages.routes.js";
import postsRoutes from "../modules/posts/posts.routes.js";
import realtimeRoutes from "../modules/realtime/realtime.routes.js";
import { createUploadsRouter } from "../modules/uploads/uploads.routes.js";
import usersRoutes from "../modules/users/users.routes.js";

export type ApiRouteLimiters = {
  auth: RequestHandler;
  upload: RequestHandler;
};

export const createApiRouter = (limiters: ApiRouteLimiters) => {
  const router = express.Router();

  router.use("/auth", createAuthRouter(limiters.auth));
  router.use("/post", postsRoutes);
  router.use("/user", usersRoutes);
  router.use("/messages", messagesRoutes);
  router.use("/realtime", realtimeRoutes);
  router.use("/uploads", createUploadsRouter(limiters.upload));

  return router;
};
