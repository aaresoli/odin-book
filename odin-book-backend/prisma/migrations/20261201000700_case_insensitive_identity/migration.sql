-- Case-insensitive identity (D5, SEC-11, known #14): email and handler become
-- citext, so unique constraints and equality lookups ignore case.
-- Aborts (no changes) if case-duplicates exist; resolve them manually first.

CREATE EXTENSION IF NOT EXISTS citext;

DO $$
DECLARE
  dup_emails TEXT;
  dup_handles TEXT;
BEGIN
  SELECT string_agg(k || ' x' || n, ', ') INTO dup_emails
  FROM (SELECT lower("email") AS k, count(*) AS n FROM "User" GROUP BY 1 HAVING count(*) > 1) s;
  SELECT string_agg(k || ' x' || n, ', ') INTO dup_handles
  FROM (SELECT lower("handler") AS k, count(*) AS n FROM "User" GROUP BY 1 HAVING count(*) > 1) s;
  IF dup_emails IS NOT NULL OR dup_handles IS NOT NULL THEN
    RAISE EXCEPTION 'case_insensitive_identity: resolve case-insensitive duplicates before migrating. emails: [%] handles: [%]',
      COALESCE(dup_emails, ''), COALESCE(dup_handles, '');
  END IF;
END $$;

-- Unique and trigram (gin_trgm_ops accepts citext, binary-coercible to text)
-- indexes are rebuilt automatically by ALTER COLUMN TYPE. Search SQL should
-- compare "handler"::text (e.g. u."handler"::text % $q / ILIKE) to use them.
ALTER TABLE "User"
  ALTER COLUMN "email" SET DATA TYPE CITEXT,
  ALTER COLUMN "handler" SET DATA TYPE CITEXT;
