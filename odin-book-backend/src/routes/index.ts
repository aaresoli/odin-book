import express from "express";
import verifyToken from "../middleware/auth.js";
import demoGuard from "../middleware/demoGuard.js";
import type { RateLimiters } from "../middleware/rateLimits.js";
import { serveOpenApiDocument } from "../openapi.js";
import { createAuthRouter } from "../modules/auth/auth.routes.js";
import messagesRoutes from "../modules/messages/messages.routes.js";
import postsRoutes from "../modules/posts/posts.routes.js";
import profileRoutes from "../modules/profile/profile.routes.js";
import { createRealtimeRouter } from "../modules/realtime/realtime.routes.js";
import { createUploadsRouter } from "../modules/uploads/uploads.routes.js";
import usersRoutes from "../modules/users/users.routes.js";

/**
 * API router. Protected domain routers get, in order: `verifyToken` (fresh `req.user`; later
 * calls inside the routers are no-ops), `demoGuard` (D13) and the per-user write limiters
 * (dispatched by method + path, see `middleware/rateLimits.ts`).
 */
export const createApiRouter = (limiters: RateLimiters) => {
  const router = express.Router();

  router.get("/openapi.json", serveOpenApiDocument);

  router.use(
    "/auth",
    createAuthRouter({
      auth: limiters.auth,
      register: limiters.register,
      loginAccount: limiters.loginAccount,
      userWrites: limiters.userWrites,
    }),
  );
  router.use("/realtime", createRealtimeRouter(limiters.realtimeTicket));

  const protectedChain = [verifyToken, demoGuard, limiters.userWrites];
  router.use("/post", ...protectedChain, postsRoutes);
  // The profile route (`PATCH /me`) takes precedence over `/:handler` routes.
  router.use("/user", ...protectedChain, profileRoutes, usersRoutes);
  router.use("/messages", ...protectedChain, messagesRoutes);
  router.use("/uploads", ...protectedChain, createUploadsRouter(limiters.upload));

  return router;
};
