/**
 * "Who liked / reposted this" lists (BE-28, SEC-04, SEC-05): visible post only, users in a block
 * relationship with the viewer hidden, newest interaction first, keyset by (createdAt, userId).
 * The "who bookmarked" list does not exist (D9).
 */
import { Prisma } from "@prisma/client";
import type { UserListItem } from "../../../../../shared/types.js";
import {
  decodeDateIdCursor,
  encodeDateIdCursor,
  keysetSqlCondition,
  sliceWithCursor,
} from "../../../lib/pagination.js";
import { queryUsers } from "../../../lib/serializers/user.js";
import type { Page } from "./feed.service.js";
import { getVisiblePostId } from "./feed.service.js";
import { limitSql } from "../../../lib/sql.js";

export type InteractorKind = "likes" | "reposts";

/** Likers/reposters of a visible post. The visibility check (404) and the page load concurrently. */
export async function getInteractors(
  viewerId: string,
  postId: string,
  kind: InteractorKind,
  page: Page,
): Promise<{ users: UserListItem[]; nextCursor: string | null }> {
  const key = decodeDateIdCursor(page.cursor);
  const table = kind === "likes" ? Prisma.raw(`"Like"`) : Prisma.raw(`"Repost"`);
  const [, rows] = await Promise.all([
    getVisiblePostId(viewerId, postId),
    queryUsers<{ sortAt: Date; sortId: string }>(
      viewerId,
      Prisma.sql`
        SELECT i."userId", i."createdAt" AS "sortAt", i."userId" AS "sortId"
        FROM ${table} i
        WHERE i."postId" = ${postId}
          AND NOT EXISTS (
            SELECT 1 FROM "Block" b
            WHERE (b."blockerId" = ${viewerId} AND b."blockedUserId" = i."userId")
               OR (b."blockerId" = i."userId" AND b."blockedUserId" = ${viewerId}))
          AND ${keysetSqlCondition(Prisma.sql`i."createdAt"`, Prisma.sql`i."userId"`, key)}
        ORDER BY i."createdAt" DESC, i."userId" DESC
        LIMIT ${limitSql(page.limit + 1)}`,
      Prisma.sql`src."sortAt" DESC, src."sortId" DESC`,
    ),
  ]);
  const { items, nextCursor } = sliceWithCursor(rows, page.limit, (row) =>
    encodeDateIdCursor({ date: row.sortAt, id: row.sortId }),
  );
  return { users: items.map((row) => row.user), nextCursor };
}
