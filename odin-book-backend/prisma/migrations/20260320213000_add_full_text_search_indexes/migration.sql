CREATE EXTENSION IF NOT EXISTS pg_trgm;

CREATE INDEX IF NOT EXISTS "Post_content_search_idx"
ON "Post"
USING GIN (to_tsvector('simple', COALESCE("content", '')));

CREATE INDEX IF NOT EXISTS "Post_content_trgm_idx"
ON "Post"
USING GIN (COALESCE("content", '') gin_trgm_ops);

CREATE INDEX IF NOT EXISTS "User_search_document_idx"
ON "User"
USING GIN (
  (
    setweight(to_tsvector('simple', COALESCE("username", '')), 'A') ||
    setweight(to_tsvector('simple', COALESCE("handler", '')), 'A')
  )
);

CREATE INDEX IF NOT EXISTS "User_username_trgm_idx"
ON "User"
USING GIN ("username" gin_trgm_ops);

CREATE INDEX IF NOT EXISTS "User_handler_trgm_idx"
ON "User"
USING GIN ("handler" gin_trgm_ops);
