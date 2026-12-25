-- User search ranks candidates by trigram similarity. GiST trigram indexes return rows in
-- similarity order (KNN: ORDER BY col <-> q), so the top candidates are read without computing
-- similarity for every match (a short or common query matches thousands of users). The GIN
-- indexes stay for substring filters elsewhere (post search by author).
CREATE INDEX "User_handler_trgm_gist_idx" ON "User" USING GIST ("handler" gist_trgm_ops);
CREATE INDEX "User_username_trgm_gist_idx" ON "User" USING GIST ("username" gist_trgm_ops);
