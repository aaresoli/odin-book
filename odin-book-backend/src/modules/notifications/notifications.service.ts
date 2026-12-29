/**
 * Notification reads (`/api/user/notifications`). Writes live in `notify.ts`.
 *
 * Visibility: notifications whose actor the viewer blocks, is blocked by, or mutes are hidden
 * (and not counted as unread), as are notifications about soft-deleted posts. Clients render
 * the text from `type` + `actor` (D16); `content` is compatibility only.
 */
import { sql } from "../../db/sql.js";
import { Prisma } from "@prisma/client";
import type { NotificationFilter } from "../../../../shared/schemas/users.js";
import type { Notification } from "../../../../shared/types.js";
import prisma from "../../db/prisma.js";
import { decodeDateIdCursor, encodeDateIdCursor, keysetSqlCondition, sliceWithCursor } from "../../lib/pagination.js";
import { isoSql, limitSql, userSummaryJsonSql } from "../../lib/sql.js";

/**
 * Users the viewer blocks, is blocked by, or mutes. Independent of the notification, so Postgres
 * builds the set once instead of checking the block both ways for every row it skips.
 */
const hiddenUsersSql = (viewerId: string): Prisma.Sql => Prisma.sql`
  SELECT "blockedUserId" FROM "Block" WHERE "blockerId" = ${viewerId}
  UNION ALL SELECT "blockerId" FROM "Block" WHERE "blockedUserId" = ${viewerId}
  UNION ALL SELECT "mutedUserId" FROM "Mute" WHERE "muterId" = ${viewerId}`;

/** Notifications the viewer may see (alias `n`). */
const visibleNotificationSql = (viewerId: string): Prisma.Sql => Prisma.sql`
  n."userId" = ${viewerId}
  AND (n."relatedUserId" IS NULL OR n."relatedUserId" NOT IN (${hiddenUsersSql(viewerId)}))
  AND (n."postId" IS NULL OR EXISTS (SELECT 1 FROM "Post" np WHERE np.id = n."postId" AND np."deletedAt" IS NULL))`;

/** "Mentions" = posts that address the viewer: mentions, replies and quotes. */
const filterSql = (filter: NotificationFilter | undefined): Prisma.Sql =>
  filter === "mentions" ? Prisma.sql`n.type IN ('MENTION', 'REPLY', 'QUOTE')` : Prisma.sql`TRUE`;

/** Unread counts stop here: clients show "99+" above 99, and counting on would read every unread row. */
export const MAX_UNREAD_COUNT = 100;

const unreadCountSql = (viewerId: string): Prisma.Sql => Prisma.sql`(
  SELECT count(*)::int FROM (
    SELECT 1 FROM "Notification" n
    WHERE ${visibleNotificationSql(viewerId)} AND n."isRead" = false
    LIMIT ${limitSql(MAX_UNREAD_COUNT)}
  ) unread)`;

/** Visible unread notifications, at most {@link MAX_UNREAD_COUNT}. */
export const countUnread = async (viewerId: string): Promise<number> => {
  const [row] = await sql<{ count: number }>(Prisma.sql`SELECT ${unreadCountSql(viewerId)} AS count`);
  return row?.count ?? 0;
};

export interface NotificationPage {
  notifications: Notification[];
  nextCursor: string | null;
  /** At most {@link MAX_UNREAD_COUNT}. */
  unreadCount: number;
  /** True when the viewer has no unread (visible) notifications at all. */
  allRead: boolean;
}

/** One statement: the page (with actor and post) and the unread count, which ignores `filter`. */
export async function listNotifications(
  viewerId: string,
  cursor: string | undefined,
  limit: number,
  filter?: NotificationFilter,
): Promise<NotificationPage> {
  const after = decodeDateIdCursor(cursor);
  const [row] = await sql<{ unread: number; items: Array<Notification & { sortAt: string }> }>(Prisma.sql`
    WITH page AS (
      SELECT n.id, n.type, n."isRead", n."createdAt", n.content, n."relatedUserId", n."postId"
      FROM "Notification" n
      WHERE ${visibleNotificationSql(viewerId)}
        AND ${filterSql(filter)}
        AND ${keysetSqlCondition(Prisma.sql`n."createdAt"`, Prisma.sql`n.id`, after)}
      ORDER BY n."createdAt" DESC, n.id DESC
      LIMIT ${limitSql(limit + 1)}
    )
    SELECT ${unreadCountSql(viewerId)} AS unread,
           COALESCE((
             SELECT json_agg(json_build_object(
                      'id', page.id,
                      'type', page.type,
                      'isRead', page."isRead",
                      'createdAt', ${isoSql(Prisma.sql`page."createdAt"`)},
                      'actor', CASE WHEN a.id IS NULL THEN NULL ELSE ${userSummaryJsonSql("a")} END,
                      'post', CASE WHEN p.id IS NULL THEN NULL
                                   ELSE json_build_object('id', p.id, 'content', p.content, 'authorHandler', pa.handler) END,
                      'content', page.content,
                      'sortAt', ${isoSql(Prisma.sql`page."createdAt"`)})
                    ORDER BY page."createdAt" DESC, page.id DESC)
             FROM page
             LEFT JOIN "User" a ON a.id = page."relatedUserId"
             LEFT JOIN "Post" p ON p.id = page."postId"
             LEFT JOIN "User" pa ON pa.id = p."authorId"), '[]'::json) AS items`);
  const unreadCount = row?.unread ?? 0;
  const page = sliceWithCursor(row?.items ?? [], limit, (n) =>
    encodeDateIdCursor({ date: new Date(n.sortAt), id: n.id }),
  );
  return {
    notifications: page.items.map(({ sortAt: _sortAt, ...notification }) => notification),
    nextCursor: page.nextCursor,
    unreadCount,
    allRead: unreadCount === 0,
  };
}

export async function markAllRead(viewerId: string): Promise<void> {
  await prisma.notification.updateMany({
    where: { userId: viewerId, isRead: false },
    data: { isRead: true },
  });
}
