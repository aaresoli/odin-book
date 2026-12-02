/**
 * "Who liked / reposted this" lists (BE-28, SEC-04, SEC-05): visible post only, users in a block
 * relationship with the viewer hidden, newest interaction first, keyset by (createdAt, userId).
 * The "who bookmarked" list does not exist (D9).
 */
import type { UserListItem } from "../../../../../shared/types.js";
import prisma from "../../../db/prisma.js";
import { AppError } from "../../../lib/AppError.js";
import { decodeDateIdCursor, encodeDateIdCursor, keysetWhere, sliceWithCursor } from "../../../lib/pagination.js";
import { postVisibilityWhere, userVisibilityWhere } from "../../../lib/relationships.js";
import { toUserListItems, userListItemSelect } from "../../../lib/serializers/user.js";
import type { Page } from "./feed.service.js";

export type InteractorKind = "likes" | "reposts";

export async function getInteractors(
  viewerId: string,
  postId: string,
  kind: InteractorKind,
  page: Page,
): Promise<{ users: UserListItem[]; nextCursor: string | null }> {
  const post = await prisma.post.findFirst({
    where: { AND: [{ id: postId }, postVisibilityWhere(viewerId)] },
    select: { id: true },
  });
  if (!post) throw AppError.notFound("Post not found");

  const key = decodeDateIdCursor(page.cursor);
  const where = {
    AND: [{ postId }, { user: userVisibilityWhere(viewerId) }, keysetWhere(key, "createdAt", "userId")],
  };
  const args = {
    where,
    orderBy: [{ createdAt: "desc" as const }, { userId: "desc" as const }],
    take: page.limit + 1,
    select: { createdAt: true, userId: true, user: { select: userListItemSelect } },
  };
  const rows = kind === "likes" ? await prisma.like.findMany(args) : await prisma.repost.findMany(args);

  const { items, nextCursor } = sliceWithCursor(rows, page.limit, (row) =>
    encodeDateIdCursor({ date: row.createdAt, id: row.userId }),
  );
  return {
    users: await toUserListItems(
      viewerId,
      items.map((row) => row.user),
    ),
    nextCursor,
  };
}
