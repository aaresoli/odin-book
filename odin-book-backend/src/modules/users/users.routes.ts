import express from "express";
import verifyToken from "../../middleware/auth.js";
import fileSizeLimit from "../../middleware/fileSizeLimit.js";
import asyncHandler from "../../lib/asyncHandler.js";
import { profileMediaUpload } from "../../lib/upload.js";
import {
  editProfile,
  getAllUsers,
  getFollowers,
  getFollowing,
  getNotifications,
  getSuggestedUsers,
  markAllNotifications,
  reportUser,
  searchUsers,
  toggleBlock,
  toggleFollow,
  toggleMute,
} from "./users.controller.js";

const router = express.Router();

router.use(verifyToken);

router.get("/", asyncHandler(getAllUsers));
router.get("/search", asyncHandler(searchUsers));
router.get("/suggested", asyncHandler(getSuggestedUsers));
router.get("/notifications", asyncHandler(getNotifications));
router.post("/notifications", asyncHandler(markAllNotifications));
router.get("/:handler/followers", asyncHandler(getFollowers));
router.get("/:handler/following", asyncHandler(getFollowing));
router.post("/:userId/follow", asyncHandler(toggleFollow));
router.post("/:userId/mute", asyncHandler(toggleMute));
router.post("/:userId/block", asyncHandler(toggleBlock));
router.post("/:userId/report", asyncHandler(reportUser));
router.post("/edit", profileMediaUpload, fileSizeLimit, asyncHandler(editProfile));

export default router;
