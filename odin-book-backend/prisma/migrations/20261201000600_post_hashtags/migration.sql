-- Hashtags extracted at write time (known #3, BE-21).
-- Rules (mirrored by extractHashtags() in shared/schemas/common.ts):
--   "#" at the start or after a char that is not [A-Za-z0-9_&/],
--   followed by [A-Za-z0-9_]+ (1-50 chars, at least one letter);
--   stored lowercase without "#", deduplicated per post.
-- Rows of soft-deleted posts stay; queries must join live posts.

CREATE TABLE "PostHashtag" (
  "postId" TEXT NOT NULL,
  "tag" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "PostHashtag_pkey" PRIMARY KEY ("postId", "tag")
);
CREATE INDEX "PostHashtag_tag_createdAt_postId_idx" ON "PostHashtag"("tag", "createdAt" DESC, "postId" DESC);
CREATE INDEX "PostHashtag_createdAt_idx" ON "PostHashtag"("createdAt");
ALTER TABLE "PostHashtag" ADD CONSTRAINT "PostHashtag_postId_fkey"
  FOREIGN KEY ("postId") REFERENCES "Post"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE FUNCTION odin_extract_hashtags(body TEXT) RETURNS SETOF TEXT
LANGUAGE sql IMMUTABLE AS $$
  SELECT DISTINCT lower(m[2])
  FROM regexp_matches(COALESCE(body, ''), '(^|[^A-Za-z0-9_&/])#([A-Za-z0-9_]+)', 'g') AS m
  WHERE length(m[2]) <= 50 AND m[2] ~ '[A-Za-z]'
$$;

CREATE FUNCTION odin_sync_post_hashtags() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'UPDATE' THEN
    DELETE FROM "PostHashtag"
    WHERE "postId" = NEW.id
      AND "tag" <> ALL (ARRAY(SELECT odin_extract_hashtags(NEW."content")));
  END IF;
  INSERT INTO "PostHashtag" ("postId", "tag", "createdAt")
  SELECT NEW.id, t, NEW."createdAt" FROM odin_extract_hashtags(NEW."content") AS t
  ON CONFLICT DO NOTHING;
  RETURN NULL;
END $$;

CREATE TRIGGER "Post_hashtags_ins" AFTER INSERT ON "Post"
  FOR EACH ROW WHEN (NEW."content" IS NOT NULL)
  EXECUTE FUNCTION odin_sync_post_hashtags();
CREATE TRIGGER "Post_hashtags_upd" AFTER UPDATE OF "content" ON "Post"
  FOR EACH ROW WHEN (OLD."content" IS DISTINCT FROM NEW."content")
  EXECUTE FUNCTION odin_sync_post_hashtags();

-- Backfill.
INSERT INTO "PostHashtag" ("postId", "tag", "createdAt")
SELECT p.id, t, p."createdAt"
FROM "Post" p, LATERAL odin_extract_hashtags(p."content") AS t
WHERE p."content" IS NOT NULL
ON CONFLICT DO NOTHING;
