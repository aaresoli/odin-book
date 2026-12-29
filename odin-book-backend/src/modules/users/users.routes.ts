import express from "express";
import {
  reportUserSchema,
  suggestedUsersQuerySchema,
  userListQuerySchema,
  userSearchQuerySchema,
} from "../../../../shared/schemas/users.js";
import asyncHandler from "../../lib/asyncHandler.js";
import { validate } from "../../middleware/validate.js";
import notificationsRoutes from "../notifications/notifications.routes.js";
import {
  deleteBlock,
  deleteFollow,
  deleteMute,
  getBlocked,
  getFollowers,
  getFollowing,
  getMuted,
  getOwnProfile,
  getProfile,
  getSuggestedUsers,
  putBlock,
  putFollow,
  putMute,
  reportUser,
  searchUsers,
} from "./users.controller.js";

/**
 * `/api/user` (verifyToken, demoGuard and per-user limiters are applied by the API router).
 * Static paths (`search`, `suggested`, `notifications`, `me`) are registered before `/:handler`.
 * `PATCH /me` lives in the profile module (mounted before this router).
 */
const router = express.Router();

const listQuery = validate(userListQuerySchema, "query");

router.get("/search", validate(userSearchQuerySchema, "query"), asyncHandler(searchUsers));
router.get("/suggested", validate(suggestedUsersQuerySchema, "query"), asyncHandler(getSuggestedUsers));
router.use("/notifications", notificationsRoutes);

router.get("/me", asyncHandler(getOwnProfile));
router.get("/me/muted", listQuery, asyncHandler(getMuted));
router.get("/me/blocked", listQuery, asyncHandler(getBlocked));

router.put("/:userId/follow", asyncHandler(putFollow));
router.delete("/:userId/follow", asyncHandler(deleteFollow));
router.put("/:userId/mute", asyncHandler(putMute));
router.delete("/:userId/mute", asyncHandler(deleteMute));
router.put("/:userId/block", asyncHandler(putBlock));
router.delete("/:userId/block", asyncHandler(deleteBlock));
router.post("/:userId/report", validate(reportUserSchema), asyncHandler(reportUser));

router.get("/:handler/followers", listQuery, asyncHandler(getFollowers));
router.get("/:handler/following", listQuery, asyncHandler(getFollowing));
router.get("/:handler", asyncHandler(getProfile));

export default router;
