import express from "express";
import { reportSchema } from "../../../../shared/schemas/common.js";
import {
  bookmarksQuerySchema,
  editPostSchema,
  feedQuerySchema,
  hashtagParamsSchema,
  postInteractionUsersQuerySchema,
  postSearchQuerySchema,
  repliesQuerySchema,
  userPostsQuerySchema,
} from "../../../../shared/schemas/posts.js";
import asyncHandler from "../../lib/asyncHandler.js";
import { rejectMultipart } from "../../lib/media.js";
import validate from "../../middleware/validate.js";
import {
  createPostBodySchema,
  createPostHandler,
  deletePostHandler,
  editPostHandler,
  getBookmarksFeed,
  getHashtagFeed,
  getHomeFeed,
  getPost,
  getPostReplies,
  getTrendingTopics,
  getUserPosts,
  legacyDeletePostHandler,
  listInteractors,
  reportPostHandler,
  searchPostsHandler,
  setInteraction,
} from "./posts.controller.js";

/** Mounted at `/api/post` behind verifyToken → demoGuard → per-user limiters (routes/index.ts). */
const router = express.Router();

router.get("/", validate(feedQuerySchema, "query"), asyncHandler(getHomeFeed));
router.get("/bookmarks", validate(bookmarksQuerySchema, "query"), asyncHandler(getBookmarksFeed));
router.get("/search", validate(postSearchQuerySchema, "query"), asyncHandler(searchPostsHandler));
router.get("/trends", asyncHandler(getTrendingTopics));
router.get(
  "/tag/:tag",
  validate({ params: hashtagParamsSchema, query: repliesQuerySchema }),
  asyncHandler(getHashtagFeed),
);
router.get("/user/:handler", validate(userPostsQuerySchema, "query"), asyncHandler(getUserPosts));
router.get("/:postId/replies", validate(repliesQuerySchema, "query"), asyncHandler(getPostReplies));
router.get(
  "/:postId/likes/users",
  validate(postInteractionUsersQuerySchema, "query"),
  asyncHandler(listInteractors("likes")),
);
router.get(
  "/:postId/reposts/users",
  validate(postInteractionUsersQuerySchema, "query"),
  asyncHandler(listInteractors("reposts")),
);
router.get("/:postId", asyncHandler(getPost));

router.post("/", rejectMultipart, validate(createPostBodySchema), asyncHandler(createPostHandler));
router.patch("/:postId", rejectMultipart, validate(editPostSchema), asyncHandler(editPostHandler));
router.delete("/:postId", asyncHandler(deletePostHandler));
router.delete("/:postId/delete", asyncHandler(legacyDeletePostHandler)); // legacy alias
router.post("/:postId/report", validate(reportSchema), asyncHandler(reportPostHandler));

for (const [path, kind, legacy] of [
  ["like", "like", "likes"],
  ["repost", "repost", "reposts"],
  ["bookmark", "bookmark", "bookmarks"],
] as const) {
  router.put(`/:postId/${path}`, asyncHandler(setInteraction(kind, "add")));
  router.delete(`/:postId/${path}`, asyncHandler(setInteraction(kind, "remove")));
  router.post(`/:postId/${legacy}`, asyncHandler(setInteraction(kind, "toggle"))); // legacy toggle
}

export default router;
