-- Following-feed repost branch: walk reposts newest-first (keyset on createdAt, id) and
-- semi-join the followed set, instead of sorting every repost (the (userId, createdAt) index
-- can't serve `userId IN (…) ORDER BY createdAt`).
CREATE INDEX "Repost_createdAt_id_idx" ON "Repost"("createdAt" DESC, "id" DESC);
