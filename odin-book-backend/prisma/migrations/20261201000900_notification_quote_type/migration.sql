-- QUOTE notifications (D14). Own migration: a new enum value cannot be used
-- in the transaction that adds it.
ALTER TYPE "NotificationType" ADD VALUE IF NOT EXISTS 'QUOTE';
