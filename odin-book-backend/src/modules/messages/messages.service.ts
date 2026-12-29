/**
 * Direct messages (PLAN §3 "Messages").
 *
 * - Conversations are computed in SQL (`DISTINCT ON` the counterpart) over the whole history and
 *   paginated by the last message's `(createdAt, id)`.
 * - Threads page backwards in time with a `(createdAt, id)` keyset: no overlap, reaches the oldest
 *   message. Reading a thread has no side effects; read receipts go through `markRead`.
 * - A block in either direction hides the conversation and forbids DMs/typing (D8).
 */
import { sql } from "../../db/sql.js";
import { Prisma } from "@prisma/client";
import type { Message, PublicUserSummary } from "../../../../shared/types.js";
import prisma from "../../db/prisma.js";
import { AppError } from "../../lib/AppError.js";
import { throttle } from "../../lib/locks.js";
import {
  decodeDateIdCursor,
  encodeDateIdCursor,
  keysetSqlCondition,
  sliceWithCursor,
  type DateIdKey,
} from "../../lib/pagination.js";
import { publishRealtimeEvent } from "../../lib/realtime.js";
import { assertCanInteract, assertUserExists, isBlockedEitherWay, lockUserPairs } from "../../lib/relationships.js";
import { publicUserSummarySelect, toPublicUserSummary } from "../../lib/serializers/user.js";
import { isoSql, limitSql, notBlockedSql, userSummaryJsonSql } from "../../lib/sql.js";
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

/** JSON for a `Message` from a "Message" alias and its sender/recipient "User" aliases. */
const messageJsonSql = (m: string, s: string, r: string, withSortKey = false): Prisma.Sql => {
  const M = Prisma.raw(m);
  return Prisma.sql`json_build_object(
    'id', ${M}.id, 'content', ${M}.content, 'senderId', ${M}."senderId", 'recipientId', ${M}."recipientId",
    'createdAt', ${isoSql(Prisma.sql`${M}."createdAt"`)}, 'isRead', ${M}."isRead",
    'sender', ${userSummaryJsonSql(s)}, 'recipient', ${userSummaryJsonSql(r)}
    ${withSortKey ? Prisma.sql`, 'sortAt', ${isoSql(Prisma.sql`${M}."createdAt"`)}` : Prisma.empty})`;
};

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

  const rows = await sql<{
    id: string;
    createdAt: Date;
    unread: number;
    user: PublicUserSummary;
    lastMessage: Message;
  }>(Prisma.sql`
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
    ),
    page AS (
      SELECT l.other, l."id", l."createdAt"
      FROM latest l
      WHERE ${keysetSqlCondition(Prisma.sql`l."createdAt"`, Prisma.sql`l."id"`, after)}
        AND ${notBlockedSql(viewerId, Prisma.sql`l.other`)}
      ORDER BY l."createdAt" DESC, l."id" DESC
      LIMIT ${limitSql(limit + 1)}
    )
    SELECT page."id", page."createdAt",
           (SELECT count(*)::int FROM "Message" u
             WHERE u."recipientId" = ${viewerId} AND u."senderId" = page.other AND u."isRead" = false) AS unread,
           ${userSummaryJsonSql("o")} AS "user",
           ${messageJsonSql("m", "s", "r")} AS "lastMessage"
    FROM page
    JOIN "Message" m ON m.id = page."id"
    JOIN "User" s ON s.id = m."senderId"
    JOIN "User" r ON r.id = m."recipientId"
    JOIN "User" o ON o.id = page.other
    ORDER BY page."createdAt" DESC, page."id" DESC`);

  const page = sliceWithCursor(rows, limit, (r) => encodeDateIdCursor({ date: r.createdAt, id: r.id }));
  const conversations = page.items.map((r): Conversation => ({
    user: r.user,
    lastMessage: r.lastMessage,
    unreadCount: r.unread,
  }));
  return { conversations, nextCursor: page.nextCursor };
}

/** Unread messages from users not in a block relationship with the viewer. */
export async function countUnreadMessages(viewerId: string): Promise<number> {
  const [row] = await sql<{ count: number }>(Prisma.sql`
    SELECT count(*)::int AS count
    FROM "Message" m
    WHERE m."recipientId" = ${viewerId} AND m."isRead" = false
      AND ${notBlockedSql(viewerId, Prisma.sql`m."senderId"`)}`);
  return row?.count ?? 0;
}

/** The newest `count` messages of one direction of a thread, before `before`. */
const directionSql = (from: string, to: string, before: DateIdKey | undefined, count: number): Prisma.Sql => Prisma.sql`
  SELECT m.* FROM "Message" m
  WHERE m."senderId" = ${from} AND m."recipientId" = ${to}
    AND ${keysetSqlCondition(Prisma.sql`m."createdAt"`, Prisma.sql`m.id`, before)}
  ORDER BY m."createdAt" DESC, m.id DESC
  LIMIT ${limitSql(count)}`;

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
  const before = decodeDateIdCursor(cursor);

  const [row] = await sql<{
    found: boolean;
    blocked: boolean;
    messages: Array<Message & { sortAt: string }>;
  }>(Prisma.sql`
    WITH page AS (
      -- One index range per direction; an OR of both would read and sort the whole conversation.
      SELECT m.* FROM (
        (${directionSql(viewerId, otherId, before, limit + 1)})
        UNION ALL
        (${directionSql(otherId, viewerId, before, limit + 1)})
      ) m
      ORDER BY m."createdAt" DESC, m.id DESC
      LIMIT ${limitSql(limit + 1)}
    )
    SELECT EXISTS (SELECT 1 FROM "User" WHERE id = ${otherId}) AS found,
           NOT ${notBlockedSql(viewerId, Prisma.sql`${otherId}`)} AS blocked,
           COALESCE((
             SELECT json_agg(${messageJsonSql("page", "s", "r", true)} ORDER BY page."createdAt" DESC, page.id DESC)
             FROM page
             JOIN "User" s ON s.id = page."senderId"
             JOIN "User" r ON r.id = page."recipientId"), '[]'::json) AS messages`);

  // Same outcomes as assertCanInteract: 404 unknown user, 403 block either way.
  if (!row?.found) throw AppError.notFound("User not found");
  if (row.blocked) throw AppError.forbidden("You can't interact with this account");
  const page = sliceWithCursor(row.messages, limit, (m) => encodeDateIdCursor({ date: new Date(m.sortAt), id: m.id }));
  return {
    messages: page.items.reverse().map(({ sortAt: _sortAt, ...message }) => message),
    nextCursor: page.nextCursor,
  };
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
