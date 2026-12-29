-- Every like, repost, bookmark, reply and view updates a counter on "Post". With full pages the
-- new row version lands on another page, so every index gets a new entry too. Leaving 10% of each
-- page free keeps the new version on the same page (a HOT update), which skips the indexes and
-- writes less WAL. Applies to pages written from now on: existing pages benefit
-- only after a rewrite (VACUUM FULL or pg_repack), which this migration does not do.
ALTER TABLE "Post" SET (fillfactor = 90);

-- The only foreign key without an index: deleting a user scanned all of "Notification".
CREATE INDEX "Notification_relatedUserId_idx" ON "Notification"("relatedUserId");
