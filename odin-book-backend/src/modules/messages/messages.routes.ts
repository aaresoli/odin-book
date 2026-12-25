import express from "express";
import {
  conversationsQuerySchema,
  messagesQuerySchema,
  sendMessageSchema,
} from "../../../../shared/schemas/messages.js";
import asyncHandler from "../../lib/asyncHandler.js";
import { validate } from "../../middleware/validate.js";
import {
  getConversations,
  getMessagesWithUser,
  getUnreadCount,
  markMessagesRead,
  sendMessage,
  sendTyping,
} from "./messages.controller.js";

/** `/api/messages` (verifyToken, demoGuard and per-user limiters are applied by the API router). */
const router = express.Router();

router.get("/conversations", validate(conversationsQuerySchema, "query"), asyncHandler(getConversations));
router.get("/unread-count", asyncHandler(getUnreadCount));
router.get("/:userId", validate(messagesQuerySchema, "query"), asyncHandler(getMessagesWithUser));
router.post("/:userId", validate(sendMessageSchema), asyncHandler(sendMessage));
router.post("/:userId/typing", asyncHandler(sendTyping));
router.post("/:userId/read", asyncHandler(markMessagesRead));

export default router;
