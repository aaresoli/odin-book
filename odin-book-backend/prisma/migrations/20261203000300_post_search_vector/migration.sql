-- Post search (SEC-06): store the full-text document instead of recomputing
-- to_tsvector(content) for every row the search filter or ranking touches (~5 µs per row; with
-- a common term the newest-first walk evaluated thousands of rows per request).
-- Generated, so writes never maintain it by hand; Prisma models it as Unsupported (read-only).
ALTER TABLE "Post"
  ADD COLUMN "searchVector" tsvector
  GENERATED ALWAYS AS (to_tsvector('simple', COALESCE("content", ''))) STORED;

CREATE INDEX "Post_searchVector_idx" ON "Post" USING GIN ("searchVector");
DROP INDEX IF EXISTS "Post_content_search_idx";
