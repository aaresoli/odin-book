/**
 * Notification reads (`/api/user/notifications`). Writes live in `notify.ts`.
 *
 * Visibility: notifications whose actor the viewer blocks, is blocked by, or mutes are hidden
 * (and not counted as unread), as are notifications about soft-deleted posts. Clients render
 * the text from `type` + `actor` (D16); `content` is compatibility only.
 */
import type { Prisma } from "@prisma/client";
import type { Notification } from "../../../../shared/types.js";
import prisma from "../../db/prisma.js";
import {
  CREATED_AT_ID_DESC,
  createdAtIdKeysetWhere,
  decodeDateIdCursor,
  encodeDateIdCursor,
  sliceWithCursor,
} from "../../lib/pagination.js";
import { userVisibilityWhere } from "../../lib/relationships.js";
import { publicUserSummarySelect, toPublicUserSummary } from "../../lib/serializers/user.js";

/** Notifications the viewer may see. */
export const visibleNotificationsWhere = (viewerId: string): Prisma.NotificationWhereInput => ({
  userId: viewerId,
  AND: [
    {
      OR: [
        { relatedUserId: null },
        {
          actor: {
            ...userVisibilityWhere(viewerId),
            mutedByUsers: { none: { muterId: viewerId } },
          },
        },
      ],
    },
    { OR: [{ postId: null }, { post: { deletedAt: null } }] },
  ],
});

const notificationSelect = {
  id: true,
  type: true,
  isRead: true,
  createdAt: true,
  content: true,
  actor: { select: publicUserSummarySelect },
  post: { select: { id: true, content: true, author: { select: { handler: true } } } },
} satisfies Prisma.NotificationSelect;

type NotificationRow = Prisma.NotificationGetPayload<{ select: typeof notificationSelect }>;

export const toNotification = (row: NotificationRow): Notification => ({
  id: row.id,
  type: row.type,
  isRead: row.isRead,
  createdAt: row.createdAt.toISOString(),
  actor: row.actor ? toPublicUserSummary(row.actor) : null,
  post: row.post
    ? { id: row.post.id, content: row.post.content, authorHandler: row.post.author.handler }
    : null,
  content: row.content,
});

export const countUnread = (viewerId: string): Promise<number> =>
  prisma.notification.count({
    where: { AND: [visibleNotificationsWhere(viewerId), { isRead: false }] },
  });

export interface NotificationPage {
  notifications: Notification[];
  nextCursor: string | null;
  unreadCount: number;
  /** True when the viewer has no unread (visible) notifications at all. */
  allRead: boolean;
}

export async function listNotifications(
  viewerId: string,
  cursor: string | undefined,
  limit: number,
): Promise<NotificationPage> {
  const after = decodeDateIdCursor(cursor);
  const [rows, unreadCount] = await Promise.all([
    prisma.notification.findMany({
      where: { AND: [visibleNotificationsWhere(viewerId), createdAtIdKeysetWhere(after)] },
      orderBy: CREATED_AT_ID_DESC,
      take: limit + 1,
      select: notificationSelect,
    }),
    countUnread(viewerId),
  ]);
  const page = sliceWithCursor(rows, limit, (n) =>
    encodeDateIdCursor({ date: n.createdAt, id: n.id }),
  );
  return {
    notifications: page.items.map(toNotification),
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
