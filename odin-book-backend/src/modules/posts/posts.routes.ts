import express from "express";
import { editPostSchema } from "../../../../shared/schemas/posts.js";
import verifyToken from "../../middleware/auth.js";
import fileSizeLimit from "../../middleware/fileSizeLimit.js";
import asyncHandler from "../../lib/asyncHandler.js";
import validate from "../../middleware/validate.js";
import { postMediaUpload } from "../../lib/upload.js";
import {
  bookmarkPost,
  createPost,
  deletePost,
  editPost,
  getBookmarksFeed,
  getHashtagPosts,
  getHomePosts,
  getPostBookmarkers,
  getPostById,
  getPostLikers,
  getPostReplies,
  getPostReposters,
  getTrendingTopics,
  getUserPostsAndReposts,
  likePost,
  reportPost,
  repostPost,
  searchPosts,
} from "./posts.controller.js";

const router = express.Router();

router.use(verifyToken);

router.get("/", asyncHandler(getHomePosts));
router.get("/bookmarks", asyncHandler(getBookmarksFeed));
router.get("/search", asyncHandler(searchPosts));
router.get("/trends", asyncHandler(getTrendingTopics));
router.get("/tag/:tag", asyncHandler(getHashtagPosts));
router.get("/user/:handler", asyncHandler(getUserPostsAndReposts));
router.get("/:postId/replies", asyncHandler(getPostReplies));
router.get("/:postId/likes/users", asyncHandler(getPostLikers));
router.get("/:postId/reposts/users", asyncHandler(getPostReposters));
router.get("/:postId/bookmarks/users", asyncHandler(getPostBookmarkers));
router.get("/:postId", asyncHandler(getPostById));
router.post("/", postMediaUpload, fileSizeLimit, asyncHandler(createPost));
router.post("/:postId/likes", asyncHandler(likePost));
router.post("/:postId/reposts", asyncHandler(repostPost));
router.post("/:postId/bookmarks", asyncHandler(bookmarkPost));
router.post("/:postId/report", asyncHandler(reportPost));
router.patch("/:postId", validate(editPostSchema), asyncHandler(editPost));
router.delete("/:postId/delete", asyncHandler(deletePost));

export default router;
