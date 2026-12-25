-- Indexes on the second key of join tables and on real access patterns
-- (BE-03, BE-23, BE-28, known #12). Plain CREATE INDEX (not CONCURRENTLY)
-- because Prisma runs each migration in a transaction; fine at current sizes.

-- Like: likers of a post / likes tab, both newest first.
CREATE INDEX "Like_postId_createdAt_idx" ON "Like"("postId", "createdAt" DESC);
CREATE INDEX "Like_userId_createdAt_idx" ON "Like"("userId", "createdAt" DESC);

-- Repost
CREATE INDEX "Repost_postId_createdAt_idx" ON "Repost"("postId", "createdAt" DESC);
CREATE INDEX "Repost_userId_createdAt_idx" ON "Repost"("userId", "createdAt" DESC);

-- Bookmark
CREATE INDEX "Bookmark_postId_idx" ON "Bookmark"("postId");
CREATE INDEX "Bookmark_userId_createdAt_idx" ON "Bookmark"("userId", "createdAt" DESC);

-- Follows: followers / following lists newest first.
CREATE INDEX "Follows_followingId_createdAt_idx" ON "Follows"("followingId", "createdAt" DESC);
CREATE INDEX "Follows_followerId_createdAt_idx" ON "Follows"("followerId", "createdAt" DESC);

-- Mute / Block reverse lookups.
CREATE INDEX "Mute_mutedUserId_idx" ON "Mute"("mutedUserId");
CREATE INDEX "Block_blockedUserId_idx" ON "Block"("blockedUserId");

-- Post: profile tabs keyset (replaces the single-column authorId index).
CREATE INDEX "Post_authorId_createdAt_id_idx" ON "Post"("authorId", "createdAt" DESC, "id" DESC);
DROP INDEX IF EXISTS "Post_authorId_idx";

-- Media is always loaded by post.
CREATE INDEX "Media_postId_idx" ON "Media"("postId");

-- Notification: per-user keyset + unread count (partial, SQL-only: Prisma
-- cannot express partial indexes; it ignores them when diffing).
CREATE INDEX "Notification_userId_createdAt_id_idx" ON "Notification"("userId", "createdAt" DESC, "id" DESC);
CREATE INDEX "Notification_userId_unread_idx" ON "Notification"("userId") WHERE "isRead" = false;
DROP INDEX IF EXISTS "Notification_userId_idx";
DROP INDEX IF EXISTS "Notification_createdAt_idx";

-- User: plain handler index duplicates the unique index (BE-13).
DROP INDEX IF EXISTS "User_handler_idx";
