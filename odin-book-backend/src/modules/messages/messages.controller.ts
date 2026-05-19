import type { Request, Response } from "express";
import { sendMessageSchema } from "../../../../shared/schemas/messages.js";
import prisma from "../../db/prisma.js";
import { AppError } from "../../lib/AppError.js";
import { param } from "../../lib/params.js";
import { publishRealtimeEvent } from "../../lib/realtime.js";

const messageUserSelect = {
  id: true,
  username: true,
  handler: true,
  avatar: true,
} as const;

interface MessageUser {
  id: string;
  username: string;
  handler: string;
  avatar: string | null;
}

interface MessageWithUsers {
  id: string;
  content: string;
  senderId: string;
  recipientId: string;
  createdAt: Date;
  isRead: boolean;
  sender: MessageUser;
  recipient: MessageUser;
}

const buildConversationSummary = (messages: MessageWithUsers[], viewerId: string) => {
  const conversationMap = new Map<
    string,
    { user: MessageUser; lastMessage: MessageWithUsers; unreadCount: number }
  >();

  for (const message of messages) {
    const otherUser = message.senderId === viewerId ? message.recipient : message.sender;
    if (!otherUser) continue;

    const existing = conversationMap.get(otherUser.id);
    if (!existing) {
      conversationMap.set(otherUser.id, {
        user: otherUser,
        lastMessage: message,
        unreadCount: 0,
      });
    }

    if (
      message.senderId === otherUser.id &&
      message.recipientId === viewerId &&
      !message.isRead
    ) {
      const conv = conversationMap.get(otherUser.id);
      if (conv) conv.unreadCount += 1;
    }
  }

  return Array.from(conversationMap.values());
};

export const getConversations = async (req: Request, res: Response): Promise<void> => {
  const messages = await prisma.message.findMany({
    where: {
      OR: [{ senderId: req.user.id }, { recipientId: req.user.id }],
    },
    orderBy: { createdAt: "desc" },
    include: {
      sender: { select: messageUserSelect },
      recipient: { select: messageUserSelect },
    },
    take: 300,
  });

  res.json({
    conversations: buildConversationSummary(messages as unknown as MessageWithUsers[], req.user.id),
  });
};

export const getMessagesWithUser = async (req: Request, res: Response): Promise<void> => {
  const userId = param(req, "userId");
  const cursor = typeof req.query.cursor === "string" ? req.query.cursor : undefined;
  const limit = Math.min(Number(req.query.limit) || 30, 100);

  const messages = await prisma.message.findMany({
    where: {
      OR: [
        { senderId: req.user.id, recipientId: userId },
        { senderId: userId, recipientId: req.user.id },
      ],
    },
    orderBy: { createdAt: "desc" },
    take: limit + 1,
    ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
    include: {
      sender: { select: messageUserSelect },
      recipient: { select: messageUserSelect },
    },
  });

  const hasMore = messages.length > limit;
  const sliced = hasMore ? messages.slice(0, limit) : messages;

  await prisma.message.updateMany({
    where: { senderId: userId, recipientId: req.user.id, isRead: false },
    data: { isRead: true },
  });

  await publishRealtimeEvent(userId, "message:read", {
    fromUserId: req.user.id,
  });

  res.json({
    messages: sliced.reverse(),
    nextCursor: hasMore ? sliced.at(-1)?.id ?? null : null,
  });
};

export const sendMessage = async (req: Request, res: Response): Promise<void> => {
  const userId = param(req, "userId");
  const parsed = sendMessageSchema.safeParse(req.body);

  if (!parsed.success) {
    throw AppError.badRequest(parsed.error.issues[0]?.message || "Message content is required");
  }

  if (userId === req.user.id) {
    throw AppError.badRequest("You cannot message yourself");
  }

  const [recipient, blocked] = await Promise.all([
    prisma.user.findUnique({ where: { id: userId }, select: messageUserSelect }),
    prisma.block.findFirst({
      where: {
        OR: [
          { blockerId: req.user.id, blockedUserId: userId },
          { blockerId: userId, blockedUserId: req.user.id },
        ],
      },
    }),
  ]);

  if (!recipient) throw AppError.notFound("Recipient not found");
  if (blocked) throw AppError.forbidden("Messaging is unavailable for this user");

  const message = await prisma.message.create({
    data: { content: parsed.data.content, senderId: req.user.id, recipientId: userId },
    include: {
      sender: { select: messageUserSelect },
      recipient: { select: messageUserSelect },
    },
  });

  await publishRealtimeEvent(userId, "message", {
    fromUserId: req.user.id,
    messageId: message.id,
    message,
  });

  res.status(201).json(message);
};

export const sendTyping = async (req: Request, res: Response): Promise<void> => {
  const userId = param(req, "userId");
  if (userId === req.user.id) {
    res.json({ success: true });
    return;
  }

  await publishRealtimeEvent(userId, "message:typing", {
    fromUserId: req.user.id,
  });

  res.json({ success: true });
};

export const markMessagesRead = async (req: Request, res: Response): Promise<void> => {
  const userId = param(req, "userId");

  await prisma.message.updateMany({
    where: { senderId: userId, recipientId: req.user.id, isRead: false },
    data: { isRead: true },
  });

  await publishRealtimeEvent(userId, "message:read", {
    fromUserId: req.user.id,
  });

  res.json({ success: true });
};
