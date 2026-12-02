import type { Request, Response } from "express";
import {
  conversationsQuerySchema,
  messagesQuerySchema,
  sendMessageSchema,
} from "../../../../shared/schemas/messages.js";
import { uuidParam } from "../../lib/params.js";
import { getValidated } from "../../middleware/validate.js";
import * as messages from "./messages.service.js";

const otherUserId = (req: Request) => uuidParam(req, "userId", "User not found");

export const getConversations = async (req: Request, res: Response): Promise<void> => {
  const { cursor, limit } = getValidated(res, "query", conversationsQuerySchema);
  res.json(await messages.listConversations(req.user.id, cursor, limit));
};

export const getUnreadCount = async (req: Request, res: Response): Promise<void> => {
  res.json({ count: await messages.countUnreadMessages(req.user.id) });
};

/** No side effects: read receipts are sent by `POST /:userId/read`. */
export const getMessagesWithUser = async (req: Request, res: Response): Promise<void> => {
  const userId = otherUserId(req);
  const { cursor, limit } = getValidated(res, "query", messagesQuerySchema);
  res.json(await messages.getThread(req.user.id, userId, cursor, limit));
};

export const sendMessage = async (req: Request, res: Response): Promise<void> => {
  const userId = otherUserId(req);
  const { content } = getValidated(res, "body", sendMessageSchema);
  res.status(201).json(await messages.sendMessage(req.user.id, userId, content));
};

export const markMessagesRead = async (req: Request, res: Response): Promise<void> => {
  const { readAt } = await messages.markRead(req.user.id, otherUserId(req));
  res.json({ success: true, readAt });
};

export const sendTyping = async (req: Request, res: Response): Promise<void> => {
  await messages.sendTyping(req.user.id, otherUserId(req));
  res.status(204).end();
};
