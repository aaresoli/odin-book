-- Soft delete, edit marker and denormalized counters for Post (D3, D4, BE-04, BE-15).
--
-- Counters are maintained ONLY by the triggers below, so seeds, scripts,
-- cascades and app code all stay consistent. Application code must never
-- write these columns.
--   likeCount / repostCount / bookmarkCount: rows in Like / Repost / Bookmark
--   replyCount: live (deletedAt IS NULL) posts whose parentId = this post
--   quoteCount: live posts whose quotedPostId = this post

ALTER TABLE "Post"
  ADD COLUMN "deletedAt" TIMESTAMP(3),
  ADD COLUMN "editedAt" TIMESTAMP(3),
  ADD COLUMN "likeCount" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN "repostCount" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN "replyCount" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN "bookmarkCount" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN "quoteCount" INTEGER NOT NULL DEFAULT 0;

-- Backfill.
UPDATE "Post" p SET "likeCount" = s.n
FROM (SELECT "postId", count(*)::int AS n FROM "Like" GROUP BY "postId") s WHERE s."postId" = p.id;
UPDATE "Post" p SET "repostCount" = s.n
FROM (SELECT "postId", count(*)::int AS n FROM "Repost" GROUP BY "postId") s WHERE s."postId" = p.id;
UPDATE "Post" p SET "bookmarkCount" = s.n
FROM (SELECT "postId", count(*)::int AS n FROM "Bookmark" GROUP BY "postId") s WHERE s."postId" = p.id;
UPDATE "Post" p SET "replyCount" = s.n
FROM (SELECT "parentId", count(*)::int AS n FROM "Post" WHERE "parentId" IS NOT NULL AND "deletedAt" IS NULL GROUP BY "parentId") s
WHERE s."parentId" = p.id;
UPDATE "Post" p SET "quoteCount" = s.n
FROM (SELECT "quotedPostId", count(*)::int AS n FROM "Post" WHERE "quotedPostId" IS NOT NULL AND "deletedAt" IS NULL GROUP BY "quotedPostId") s
WHERE s."quotedPostId" = p.id;

-- Interaction counters: statement-level triggers with transition tables, so
-- bulk inserts/deletes (seed createMany, cascades) cost one UPDATE per statement.
-- TG_ARGV[0] = counter column on "Post".
CREATE FUNCTION odin_post_interaction_count_inc() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  EXECUTE format(
    'UPDATE "Post" p SET %1$I = p.%1$I + d.n
       FROM (SELECT "postId", count(*)::int AS n FROM new_rows GROUP BY "postId") d
      WHERE p.id = d."postId"',
    TG_ARGV[0]);
  RETURN NULL;
END $$;

CREATE FUNCTION odin_post_interaction_count_dec() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  EXECUTE format(
    'UPDATE "Post" p SET %1$I = p.%1$I - d.n
       FROM (SELECT "postId", count(*)::int AS n FROM old_rows GROUP BY "postId") d
      WHERE p.id = d."postId"',
    TG_ARGV[0]);
  RETURN NULL;
END $$;

CREATE TRIGGER "Like_count_ins" AFTER INSERT ON "Like" REFERENCING NEW TABLE AS new_rows
  FOR EACH STATEMENT EXECUTE FUNCTION odin_post_interaction_count_inc('likeCount');
CREATE TRIGGER "Like_count_del" AFTER DELETE ON "Like" REFERENCING OLD TABLE AS old_rows
  FOR EACH STATEMENT EXECUTE FUNCTION odin_post_interaction_count_dec('likeCount');
CREATE TRIGGER "Repost_count_ins" AFTER INSERT ON "Repost" REFERENCING NEW TABLE AS new_rows
  FOR EACH STATEMENT EXECUTE FUNCTION odin_post_interaction_count_inc('repostCount');
CREATE TRIGGER "Repost_count_del" AFTER DELETE ON "Repost" REFERENCING OLD TABLE AS old_rows
  FOR EACH STATEMENT EXECUTE FUNCTION odin_post_interaction_count_dec('repostCount');
CREATE TRIGGER "Bookmark_count_ins" AFTER INSERT ON "Bookmark" REFERENCING NEW TABLE AS new_rows
  FOR EACH STATEMENT EXECUTE FUNCTION odin_post_interaction_count_inc('bookmarkCount');
CREATE TRIGGER "Bookmark_count_del" AFTER DELETE ON "Bookmark" REFERENCING OLD TABLE AS old_rows
  FOR EACH STATEMENT EXECUTE FUNCTION odin_post_interaction_count_dec('bookmarkCount');

-- Reply / quote counters: row-level, reacting to insert, hard delete, and
-- changes of parentId / quotedPostId / deletedAt (soft delete & restore).
-- Counter updates never touch those columns, so there is no recursion.
CREATE FUNCTION odin_post_relation_counts() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP IN ('UPDATE', 'DELETE') AND OLD."deletedAt" IS NULL THEN
    IF OLD."parentId" IS NOT NULL THEN
      UPDATE "Post" SET "replyCount" = "replyCount" - 1 WHERE id = OLD."parentId";
    END IF;
    IF OLD."quotedPostId" IS NOT NULL THEN
      UPDATE "Post" SET "quoteCount" = "quoteCount" - 1 WHERE id = OLD."quotedPostId";
    END IF;
  END IF;
  IF TG_OP IN ('UPDATE', 'INSERT') AND NEW."deletedAt" IS NULL THEN
    IF NEW."parentId" IS NOT NULL THEN
      UPDATE "Post" SET "replyCount" = "replyCount" + 1 WHERE id = NEW."parentId";
    END IF;
    IF NEW."quotedPostId" IS NOT NULL THEN
      UPDATE "Post" SET "quoteCount" = "quoteCount" + 1 WHERE id = NEW."quotedPostId";
    END IF;
  END IF;
  RETURN NULL;
END $$;

CREATE TRIGGER "Post_relation_counts_ins_del" AFTER INSERT OR DELETE ON "Post"
  FOR EACH ROW EXECUTE FUNCTION odin_post_relation_counts();
CREATE TRIGGER "Post_relation_counts_upd" AFTER UPDATE OF "parentId", "quotedPostId", "deletedAt" ON "Post"
  FOR EACH ROW
  WHEN (OLD."parentId" IS DISTINCT FROM NEW."parentId"
     OR OLD."quotedPostId" IS DISTINCT FROM NEW."quotedPostId"
     OR (OLD."deletedAt" IS NULL) <> (NEW."deletedAt" IS NULL))
  EXECUTE FUNCTION odin_post_relation_counts();

-- Live top-level posts (for-you feed keyset). Partial => SQL-only (Prisma
-- cannot express partial indexes and ignores them when diffing).
CREATE INDEX "Post_live_top_level_idx" ON "Post"("createdAt" DESC, "id" DESC)
  WHERE "parentId" IS NULL AND "deletedAt" IS NULL;
