-- Normalize handlers: strip leading "@" if present (idempotent)
UPDATE "User"
SET "handler" = REGEXP_REPLACE("handler", '^@+', '')
WHERE "handler" LIKE '@%';

-- Add MENTION to NotificationType enum (PostgreSQL syntax)
ALTER TYPE "NotificationType" ADD VALUE IF NOT EXISTS 'MENTION';

-- Add view counter to Post
ALTER TABLE "Post" ADD COLUMN IF NOT EXISTS "viewCount" INTEGER NOT NULL DEFAULT 0;
