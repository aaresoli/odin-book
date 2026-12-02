/**
 * Direct messages (PLAN §3 "Messages").
 *
 * - Conversations are computed in SQL (`DISTINCT ON` the counterpart) over the whole history and
 *   paginated by the last message's `(createdAt, id)`.
 * - Threads page backwards in time with a `(createdAt, id)` keyset: no overlap, reaches the oldest
 *   message. Reading a thread has no side effects; read receipts go through `markRead`.
 * - A block in either direction hides the conversation and forbids DMs/typing (D8).
 */
import { Prisma } from "@prisma/client";
import type { Message, PublicUserSummary } from "../../../../shared/types.js";
import prisma from "../../db/prisma.js";
import { AppError } from "../../lib/AppError.js";
import { throttle } from "../../lib/locks.js";
import {
  decodeDateIdCursor,
  encodeDateIdCursor,
  keysetSqlCondition,
  createdAtIdKeysetWhere,
  CREATED_AT_ID_DESC,
  sliceWithCursor,
} from "../../lib/pagination.js";
import { publishRealtimeEvent } from "../../lib/realtime.js";
import { assertCanInteract, assertUserExists, isBlockedEitherWay, lockUserPairs } from "../../lib/relationships.js";
import { publicUserSummarySelect, toPublicUserSummary } from "../../lib/serializers/user.js";
import { runWithRealtime } from "../notifications/notify.js";

/** At most one `message:typing` event per (sender, recipient) per window. */
export const TYPING_THROTTLE_MS = 2000;

const messageSelect = {
  id: true,
  content: true,
  senderId: true,
  recipientId: true,
  createdAt: true,
  isRead: true,
  sender: { select: publicUserSummarySelect },
  recipient: { select: publicUserSummarySelect },
} satisfies Prisma.MessageSelect;

type MessageRow = Prisma.MessageGetPayload<{ select: typeof messageSelect }>;

export const toMessage = (row: MessageRow): Message => ({
  id: row.id,
  content: row.content,
  senderId: row.senderId,
  recipientId: row.recipientId,
  createdAt: row.createdAt.toISOString(),
  isRead: row.isRead,
  sender: toPublicUserSummary(row.sender),
  recipient: toPublicUserSummary(row.recipient),
});

const assertNotSelf = (viewerId: string, otherId: string) => {
  if (viewerId === otherId) throw AppError.badRequest("You cannot message yourself");
};

/** SQL condition: no block between `viewerId` and the user id in `otherColumn`. */
const notBlockedSql = (viewerId: string, otherColumn: Prisma.Sql) => Prisma.sql`NOT EXISTS (
  SELECT 1 FROM "Block" b
  WHERE (b."blockerId" = ${viewerId} AND b."blockedUserId" = ${otherColumn})
     OR (b."blockerId" = ${otherColumn} AND b."blockedUserId" = ${viewerId})
)`;

export interface Conversation {
  user: PublicUserSummary;
  lastMessage: Message;
  unreadCount: number;
}

export async function listConversations(
  viewerId: string,
  cursor: string | undefined,
  limit: number,
): Promise<{ conversations: Conversation[]; nextCursor: string | null }> {
  const after = decodeDateIdCursor(cursor);

  const rows = await prisma.$queryRaw<{ other: string; id: string; createdAt: Date; unread: number }[]>`
    WITH latest AS (
      SELECT DISTINCT ON (t.other) t.other, t."id", t."createdAt"
      FROM (
        SELECT CASE WHEN m."senderId" = ${viewerId} THEN m."recipientId" ELSE m."senderId" END AS other,
               m."id", m."createdAt"
        FROM "Message" m
        WHERE m."senderId" = ${viewerId} OR m."recipientId" = ${viewerId}
      ) t
      WHERE t.other <> ${viewerId}
      ORDER BY t.other, t."createdAt" DESC, t."id" DESC
    )
    SELECT l.other, l."id", l."createdAt",
      (
        SELECT count(*)::int FROM "Message" u
        WHERE u."recipientId" = ${viewerId} AND u."senderId" = l.other AND u."isRead" = false
      ) AS unread
    FROM latest l
    WHERE ${keysetSqlCondition(Prisma.sql`l."createdAt"`, Prisma.sql`l."id"`, after)}
      AND ${notBlockedSql(viewerId, Prisma.sql`l.other`)}
    ORDER BY l."createdAt" DESC, l."id" DESC
    LIMIT ${limit + 1}`;

  const page = sliceWithCursor(rows, limit, (r) => encodeDateIdCursor({ date: r.createdAt, id: r.id }));

  const messages = await prisma.message.findMany({
    where: { id: { in: page.items.map((r) => r.id) } },
    select: messageSelect,
  });
  const byId = new Map(messages.map((m) => [m.id, m]));

  const conversations = page.items.flatMap((r): Conversation[] => {
    const message = byId.get(r.id);
    if (!message) return [];
    const user = message.senderId === viewerId ? message.recipient : message.sender;
    return [{ user: toPublicUserSummary(user), lastMessage: toMessage(message), unreadCount: r.unread }];
  });

  return { conversations, nextCursor: page.nextCursor };
}

/** Unread messages from users not in a block relationship with the viewer. */
export async function countUnreadMessages(viewerId: string): Promise<number> {
  const [row] = await prisma.$queryRaw<{ count: number }[]>`
    SELECT count(*)::int AS count
    FROM "Message" m
    WHERE m."recipientId" = ${viewerId} AND m."isRead" = false
      AND ${notBlockedSql(viewerId, Prisma.sql`m."senderId"`)}`;
  return row?.count ?? 0;
}

/**
 * A page of the thread with `otherId`, ascending; `nextCursor` points at the next **older**
 * page. 404 unknown user, 403 block either way. No side effects.
 */
export async function getThread(
  viewerId: string,
  otherId: string,
  cursor: string | undefined,
  limit: number,
): Promise<{ messages: Message[]; nextCursor: string | null }> {
  assertNotSelf(viewerId, otherId);
  await assertCanInteract(viewerId, otherId);
  const before = decodeDateIdCursor(cursor);

  const rows = await prisma.message.findMany({
    where: {
      AND: [
        {
          OR: [
            { senderId: viewerId, recipientId: otherId },
            { senderId: otherId, recipientId: viewerId },
          ],
        },
        createdAtIdKeysetWhere(before),
      ],
    },
    orderBy: CREATED_AT_ID_DESC,
    take: limit + 1,
    select: messageSelect,
  });

  const page = sliceWithCursor(rows, limit, (m) => encodeDateIdCursor({ date: m.createdAt, id: m.id }));
  return { messages: [...page.items].reverse().map(toMessage), nextCursor: page.nextCursor };
}

export async function sendMessage(senderId: string, recipientId: string, content: string): Promise<Message> {
  assertNotSelf(senderId, recipientId);

  return runWithRealtime(async (tx, outbox) => {
    // Check under the pair lock so a concurrent block can't let one message through (R1-03).
    await lockUserPairs(tx, senderId, [recipientId]);
    await assertCanInteract(senderId, recipientId, tx);
    const row = await tx.message.create({
      data: { content, senderId, recipientId },
      select: messageSelect,
    });
    const message = toMessage(row);
    outbox.add(recipientId, "message", { fromUserId: senderId, messageId: message.id, message });
    return message;
  });
}

/**
 * Marks every message from `otherId` to the viewer as read. Publishes
 * `message:read { fromUserId: viewer, readAt }` to `otherId` only when something changed and
 * the pair is not in a block relationship.
 */
export async function markRead(viewerId: string, otherId: string): Promise<{ readAt: string }> {
  assertNotSelf(viewerId, otherId);
  await assertUserExists(otherId);
  const readAt = new Date().toISOString();

  const { count } = await prisma.message.updateMany({
    where: { senderId: otherId, recipientId: viewerId, isRead: false },
    data: { isRead: true },
  });
  if (count > 0 && !(await isBlockedEitherWay(viewerId, otherId))) {
    await publishRealtimeEvent(otherId, "message:read", { fromUserId: viewerId, readAt });
  }
  return { readAt };
}

/** Typing indicator: 404/403 like a DM; silently throttled per pair. */
export async function sendTyping(senderId: string, recipientId: string): Promise<void> {
  assertNotSelf(senderId, recipientId);
  await assertCanInteract(senderId, recipientId);
  if (await throttle(`typing:${senderId}:${recipientId}`, TYPING_THROTTLE_MS)) {
    await publishRealtimeEvent(recipientId, "message:typing", { fromUserId: senderId });
  }
}
