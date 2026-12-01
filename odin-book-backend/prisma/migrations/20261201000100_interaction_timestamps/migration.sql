-- Interaction timestamps (BE known #12, BE-28).
-- Existing rows get the earliest matching notification time when one exists,
-- otherwise the migration time.

ALTER TABLE "Like" ADD COLUMN "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP;
ALTER TABLE "Follows" ADD COLUMN "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP;

UPDATE "Like" l
SET "createdAt" = n."createdAt"
FROM (
  SELECT "relatedUserId", "postId", MIN("createdAt") AS "createdAt"
  FROM "Notification"
  WHERE "type" = 'LIKE' AND "relatedUserId" IS NOT NULL AND "postId" IS NOT NULL
  GROUP BY "relatedUserId", "postId"
) n
WHERE n."relatedUserId" = l."userId" AND n."postId" = l."postId";

UPDATE "Follows" f
SET "createdAt" = n."createdAt"
FROM (
  SELECT "relatedUserId", "userId", MIN("createdAt") AS "createdAt"
  FROM "Notification"
  WHERE "type" = 'FOLLOW' AND "relatedUserId" IS NOT NULL
  GROUP BY "relatedUserId", "userId"
) n
WHERE n."relatedUserId" = f."followerId" AND n."userId" = f."followingId";
