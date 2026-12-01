-- Forward normalization of "Message" (BE-01). Idempotent and lossless:
-- databases that never ran 20260320120000_drop_message_model kept the 2024
-- RESTRICT FKs and single-column indexes; this converges every environment.
-- (Environments still on the 2024 schema must first run
--  `prisma migrate resolve --applied 20260320120000_drop_message_model`
--  so that the historical DROP TABLE never executes.)

ALTER TABLE "Message" DROP CONSTRAINT IF EXISTS "Message_senderId_fkey";
ALTER TABLE "Message" DROP CONSTRAINT IF EXISTS "Message_recipientId_fkey";
ALTER TABLE "Message"
  ADD CONSTRAINT "Message_senderId_fkey" FOREIGN KEY ("senderId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  ADD CONSTRAINT "Message_recipientId_fkey" FOREIGN KEY ("recipientId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

DROP INDEX IF EXISTS "Message_senderId_idx";
DROP INDEX IF EXISTS "Message_recipientId_idx";
DROP INDEX IF EXISTS "Message_createdAt_idx";
CREATE INDEX IF NOT EXISTS "Message_senderId_createdAt_idx" ON "Message"("senderId", "createdAt");
CREATE INDEX IF NOT EXISTS "Message_recipientId_createdAt_idx" ON "Message"("recipientId", "createdAt");

-- Thread lookups (sender, recipient) newest first, and unread counts (partial, SQL-only).
CREATE INDEX IF NOT EXISTS "Message_senderId_recipientId_createdAt_idx" ON "Message"("senderId", "recipientId", "createdAt" DESC);
CREATE INDEX IF NOT EXISTS "Message_recipientId_unread_idx" ON "Message"("recipientId") WHERE "isRead" = false;
