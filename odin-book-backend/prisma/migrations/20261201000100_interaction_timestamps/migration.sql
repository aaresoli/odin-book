-- Interaction timestamps (BE known #12, BE-28).
-- Existing rows get the earliest matching notification time when one exists. Otherwise they get
-- the earliest moment the interaction could have happened (the later of the post's and the
-- liker's creation for likes; the later of both accounts' creation for follows) instead of the
-- migration time, so old rows don't jump to the top of newest-first lists (review R1-08).

ALTER TABLE "Like" ADD COLUMN "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP;
ALTER TABLE "Follows" ADD COLUMN "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP;

UPDATE "Like" l
SET "createdAt" = GREATEST(p."createdAt", u."createdAt")
FROM "Post" p, "User" u
WHERE p.id = l."postId" AND u.id = l."userId";

UPDATE "Follows" f
SET "createdAt" = GREATEST(a."createdAt", b."createdAt")
FROM "User" a, "User" b
WHERE a.id = f."followerId" AND b.id = f."followingId";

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
