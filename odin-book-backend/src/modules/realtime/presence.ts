import { Prisma } from "@prisma/client";
import prisma from "../../db/prisma.js";
import { sql } from "../../db/sql.js";
import logger from "../../lib/logger.js";
import { hasLocalConnection, publishToUsers } from "../../lib/realtime.js";
import { limitSql } from "../../lib/sql.js";

export const MAX_PRESENCE_AUDIENCE = 50;

/**
 * The user's most recent DM partners (≤50), excluding anyone in a block relationship with them.
 * These are the users who receive this user's presence changes.
 */
export const getPresenceAudience = async (userId: string): Promise<string[]> => {
  const rows = await prisma.$queryRaw<{ other: string }[]>`
    SELECT t.other
    FROM (
      SELECT CASE WHEN m."senderId" = ${userId} THEN m."recipientId" ELSE m."senderId" END AS other,
             MAX(m."createdAt") AS last_at
      FROM "Message" m
      WHERE m."senderId" = ${userId} OR m."recipientId" = ${userId}
      GROUP BY 1
    ) t
    WHERE t.other <> ${userId}
      AND NOT EXISTS (
        SELECT 1 FROM "Block" b
        WHERE (b."blockerId" = ${userId} AND b."blockedUserId" = t.other)
           OR (b."blockerId" = t.other AND b."blockedUserId" = ${userId})
      )
    ORDER BY t.last_at DESC
    LIMIT ${limitSql(MAX_PRESENCE_AUDIENCE)}`;
  return rows.map((row) => row.other);
};

/**
 * Keeps only the viewer's own id and ids that share a DM thread with the viewer — the same kind of
 * audience that receives presence pushes — so the pull endpoint can't be used to watch strangers'
 * activity (R1-05).
 */
export const filterDmPartners = async (viewerId: string, ids: string[]): Promise<string[]> => {
  const others = ids.filter((id) => id !== viewerId);
  if (others.length === 0) return ids;
  // One probe of "Message_senderId_recipientId_createdAt_idx" per id and direction, however long the history.
  const rows = await sql<{ id: string }>(Prisma.sql`
    SELECT t.id
    FROM unnest(${others}::text[]) AS t(id)
    WHERE EXISTS (SELECT 1 FROM "Message" m WHERE m."senderId" = ${viewerId} AND m."recipientId" = t.id)
       OR EXISTS (SELECT 1 FROM "Message" m WHERE m."senderId" = t.id AND m."recipientId" = ${viewerId})`);
  const partners = new Set(rows.map((row) => row.id));
  return ids.filter((id) => id === viewerId || partners.has(id));
};

/** Removes ids that are in a block relationship (either direction) with the viewer. */
export const filterBlocked = async (viewerId: string, ids: string[]): Promise<string[]> => {
  if (ids.length === 0) return [];
  const blocks = await prisma.block.findMany({
    where: {
      OR: [
        { blockerId: viewerId, blockedUserId: { in: ids } },
        { blockedUserId: viewerId, blockerId: { in: ids } },
      ],
    },
    select: { blockerId: true, blockedUserId: true },
  });
  const hidden = new Set(blocks.map((b) => (b.blockerId === viewerId ? b.blockedUserId : b.blockerId)));
  return ids.filter((id) => !hidden.has(id));
};

/**
 * Publishes `presence {userId, online}` to the user's recent DM partners and the user's own tabs.
 * Skipped when the user reconnected (or left) while the audience was loading: the newer change
 * makes its own broadcast, and this one could arrive after it.
 */
export const broadcastPresence = async (userId: string, online: boolean): Promise<void> => {
  try {
    const audience = await getPresenceAudience(userId);
    if (hasLocalConnection(userId) !== online) return;
    await publishToUsers([...audience, userId], "presence", { userId, online });
  } catch (error) {
    logger.warn({ err: error }, "Presence broadcast failed");
  }
};
