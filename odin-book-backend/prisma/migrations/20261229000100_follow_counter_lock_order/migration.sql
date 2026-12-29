-- The follow-counter trigger (20261203000100_user_follow_counters) updated the affected "User"
-- rows in whatever order the plan produced, so overlapping follows, unfollows and blocks could
-- each hold a row the other needed and deadlock. Lock the rows in id order first: every
-- statement then queues for them in the same order. FOR NO KEY UPDATE is the lock the UPDATE
-- takes anyway, so foreign-key checks on "User" are still not blocked.
CREATE OR REPLACE FUNCTION odin_user_follow_counts() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  sign int := TG_ARGV[0]::int;
BEGIN
  IF TG_OP = 'INSERT' THEN
    PERFORM 1 FROM "User" u
      WHERE u.id IN (SELECT "followingId" FROM new_rows UNION SELECT "followerId" FROM new_rows)
      ORDER BY u.id
      FOR NO KEY UPDATE;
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
    PERFORM 1 FROM "User" u
      WHERE u.id IN (SELECT "followingId" FROM old_rows UNION SELECT "followerId" FROM old_rows)
      ORDER BY u.id
      FOR NO KEY UPDATE;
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
