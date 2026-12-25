-- Notification dedupe (known #4): at most one notification per
-- (recipient, type, actor, post) and one FOLLOW per (recipient, actor).
-- notify.ts inserts with ON CONFLICT DO NOTHING (createMany skipDuplicates).
-- Partial unique indexes are SQL-only (Prisma ignores them when diffing).

-- Keep the earliest of each duplicate group.
DELETE FROM "Notification" n
USING "Notification" keep
WHERE n."postId" IS NOT NULL AND n."relatedUserId" IS NOT NULL
  AND keep."userId" = n."userId" AND keep."type" = n."type"
  AND keep."relatedUserId" = n."relatedUserId" AND keep."postId" = n."postId"
  AND (keep."createdAt", keep.id) < (n."createdAt", n.id);

DELETE FROM "Notification" n
USING "Notification" keep
WHERE n."postId" IS NULL AND n."relatedUserId" IS NOT NULL
  AND keep."postId" IS NULL
  AND keep."userId" = n."userId" AND keep."type" = n."type"
  AND keep."relatedUserId" = n."relatedUserId"
  AND (keep."createdAt", keep.id) < (n."createdAt", n.id);

-- Post-related notifications (LIKE, REPOST, REPLY, MENTION, QUOTE). For
-- REPLY/MENTION/QUOTE the postId is the acting post, so this is per post.
CREATE UNIQUE INDEX "Notification_post_dedupe_key"
  ON "Notification"("userId", "type", "relatedUserId", "postId")
  WHERE "postId" IS NOT NULL AND "relatedUserId" IS NOT NULL;

-- FOLLOW (no post).
CREATE UNIQUE INDEX "Notification_follow_dedupe_key"
  ON "Notification"("userId", "type", "relatedUserId")
  WHERE "postId" IS NULL;
