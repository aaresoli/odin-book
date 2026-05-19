import express from "express";
import verifyToken from "../../middleware/auth.js";
import asyncHandler from "../../lib/asyncHandler.js";
import {
  getConversations,
  getMessagesWithUser,
  markMessagesRead,
  sendMessage,
  sendTyping,
} from "./messages.controller.js";

const router = express.Router();

router.use(verifyToken);

router.get("/conversations", asyncHandler(getConversations));
router.get("/:userId", asyncHandler(getMessagesWithUser));
router.post("/:userId", asyncHandler(sendMessage));
router.post("/:userId/typing", asyncHandler(sendTyping));
router.post("/:userId/read", asyncHandler(markMessagesRead));

export default router;
