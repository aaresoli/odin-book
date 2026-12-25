-- One report per reporter and target (SEC-15, BE-26). Keeps the earliest row.
DELETE FROM "Report" r
USING "Report" keep
WHERE r."postId" IS NOT NULL
  AND keep."reporterId" = r."reporterId" AND keep."postId" = r."postId"
  AND (keep."createdAt", keep.id) < (r."createdAt", r.id);

DELETE FROM "Report" r
USING "Report" keep
WHERE r."targetUserId" IS NOT NULL
  AND keep."reporterId" = r."reporterId" AND keep."targetUserId" = r."targetUserId"
  AND (keep."createdAt", keep.id) < (r."createdAt", r.id);

-- NULLs are distinct, so a post report (targetUserId NULL) never collides with
-- a user report (postId NULL).
CREATE UNIQUE INDEX "Report_reporterId_postId_key" ON "Report"("reporterId", "postId");
CREATE UNIQUE INDEX "Report_reporterId_targetUserId_key" ON "Report"("reporterId", "targetUserId");
