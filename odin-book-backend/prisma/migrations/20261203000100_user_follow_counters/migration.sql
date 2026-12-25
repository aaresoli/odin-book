-- Denormalized follow counters on "User" (same pattern as the Post counters in
-- 20261201000400_post_soft_delete_and_counters): maintained ONLY by the triggers below, so
-- profiles, user lists, search ranking and "who to follow" read a column instead of
-- counting "Follows" rows (the suggestions query aggregated the whole table per request).
--   followerCount:  rows in "Follows" with followingId = this user
--   followingCount: rows in "Follows" with followerId  = this user

ALTER TABLE "User"
  ADD COLUMN "followerCount" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN "followingCount" INTEGER NOT NULL DEFAULT 0;

-- Backfill.
UPDATE "User" u SET "followerCount" = s.n
FROM (SELECT "followingId" AS id, count(*)::int AS n FROM "Follows" GROUP BY 1) s WHERE s.id = u.id;
UPDATE "User" u SET "followingCount" = s.n
FROM (SELECT "followerId" AS id, count(*)::int AS n FROM "Follows" GROUP BY 1) s WHERE s.id = u.id;

-- Statement-level with transition tables: bulk inserts/deletes (seed, cascades, blocks) cost
-- one UPDATE per statement. Both columns change in ONE UPDATE so each statement locks each
-- affected user row once. TG_ARGV[0] = +1 (insert) or -1 (delete).
CREATE FUNCTION odin_user_follow_counts() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  sign int := TG_ARGV[0]::int;
BEGIN
  IF TG_OP = 'INSERT' THEN
    UPDATE "User" u
       SET "followerCount" = u."followerCount" + sign * d.followers,
           "followingCount" = u."followingCount" + sign * d.following
      FROM (SELECT id, sum(followers)::int AS followers, sum(following)::int AS following
              FROM (SELECT "followingId" AS id, 1 AS followers, 0 AS following FROM new_rows
                    UNION ALL
                    SELECT "followerId", 0, 1 FROM new_rows) x
             GROUP BY id) d
     WHERE u.id = d.id;
  ELSE
    UPDATE "User" u
       SET "followerCount" = u."followerCount" + sign * d.followers,
           "followingCount" = u."followingCount" + sign * d.following
      FROM (SELECT id, sum(followers)::int AS followers, sum(following)::int AS following
              FROM (SELECT "followingId" AS id, 1 AS followers, 0 AS following FROM old_rows
                    UNION ALL
                    SELECT "followerId", 0, 1 FROM old_rows) x
             GROUP BY id) d
     WHERE u.id = d.id;
  END IF;
  RETURN NULL;
END $$;

CREATE TRIGGER "Follows_count_ins" AFTER INSERT ON "Follows" REFERENCING NEW TABLE AS new_rows
  FOR EACH STATEMENT EXECUTE FUNCTION odin_user_follow_counts('1');
CREATE TRIGGER "Follows_count_del" AFTER DELETE ON "Follows" REFERENCING OLD TABLE AS old_rows
  FOR EACH STATEMENT EXECUTE FUNCTION odin_user_follow_counts('-1');

-- "Who to follow" falls back to popularity: newest-first among equals.
CREATE INDEX "User_followerCount_createdAt_id_idx" ON "User"("followerCount" DESC, "createdAt" DESC, "id" DESC);
