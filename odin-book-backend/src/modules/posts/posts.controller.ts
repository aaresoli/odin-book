/**
 * Thin HTTP layer for posts: parse (validated input) → service → serialize.
 * Business rules live in `services/*`; shapes in `post.serializer.ts`.
 */
import type { Request, Response } from "express";
import { z } from "zod";
import { reportSchema } from "../../../../shared/schemas/common.js";
import {
  bookmarksQuerySchema,
  createPostSchema,
  editPostSchema,
  feedQuerySchema,
  hashtagParamsSchema,
  postInteractionUsersQuerySchema,
  postSearchQuerySchema,
  repliesQuerySchema,
  userPostsQuerySchema,
} from "../../../../shared/schemas/posts.js";
import { uuidParam } from "../../lib/params.js";
import { recordPostView } from "../../lib/views.js";
import { currentUser } from "../../middleware/auth.js";
import { assertNotDemo } from "../../middleware/demoGuard.js";
import { getValidated } from "../../middleware/validate.js";
import {
  getBookmarks,
  getFollowingFeed,
  getForYouFeed,
  getHashtagPosts,
  getProfilePosts,
  getReplies,
  getVisiblePost,
} from "./services/feed.service.js";
import {
  addInteraction,
  removeInteraction,
  toggleInteraction,
  toInteractionResponse,
  type InteractionKind,
} from "./services/interactions.service.js";
import { getInteractors, type InteractorKind } from "./services/interactors.service.js";
import { createPost, deletePost, editPost, reportPost } from "./services/posts.service.js";
import { searchPosts } from "./services/search.service.js";
import { getTrends } from "./services/trends.service.js";

const postIdOf = (req: Request) => uuidParam(req, "postId", "Post not found");

/**
 * `POST /api/post` body: the v2 schema, also accepting the pre-v2 client's shapes for one release
 * (transition compatibility, PLAN §6): `gif` as a URL string, `parentId`/`quotedPostId: null`,
 * and a GIF sent inside `media` as `{ url, type: "GIF" }`. Validation rules are unchanged: the
 * GIF still has to be a Giphy URL and uploaded media still needs an owned `publicId`.
 */
const normalizeLegacyCreateBody = (body: unknown): unknown => {
  if (!body || typeof body !== "object" || Array.isArray(body)) return body;
  const next: Record<string, unknown> = { ...(body as Record<string, unknown>) };
  for (const key of ["parentId", "quotedPostId"] as const) {
    if (next[key] === null || next[key] === "") delete next[key];
  }
  if (Array.isArray(next.media)) {
    const legacyGifs = next.media.filter(
      (item): item is { url: unknown } =>
        Boolean(item) && typeof item === "object" && (item as { type?: unknown }).type === "GIF" && "url" in item,
    );
    if (legacyGifs.length > 0) {
      next.media = next.media.filter((item) => !legacyGifs.includes(item as { url: unknown }));
      if (next.gif === undefined && legacyGifs.length === 1) next.gif = { url: legacyGifs[0].url };
      else next.media = [...(next.media as unknown[]), ...legacyGifs]; // let validation reject extras
    }
    if ((next.media as unknown[]).length === 0) delete next.media;
  }
  if (typeof next.gif === "string") {
    const url = next.gif.trim();
    if (url) next.gif = { url };
    else delete next.gif;
  }
  return next;
};

export const createPostBodySchema = z.preprocess(normalizeLegacyCreateBody, createPostSchema);

export const getHomeFeed = async (req: Request, res: Response): Promise<void> => {
  const { feedType, cursor, limit } = getValidated(res, "query", feedQuerySchema);
  const viewerId = req.user.id;
  const page =
    feedType === "following"
      ? await getFollowingFeed(viewerId, { cursor, limit })
      : await getForYouFeed(viewerId, { cursor, limit });
  res.json({ ...page, feedType });
};

export const getPost = async (req: Request, res: Response): Promise<void> => {
  const post = await getVisiblePost(req.user.id, postIdOf(req));
  const viewer = await currentUser(req);
  void recordPostView(post.id, viewer.id, { authorId: post.authorId });
  res.json(post);
};

export const getPostReplies = async (req: Request, res: Response): Promise<void> => {
  const { cursor, limit } = getValidated(res, "query", repliesQuerySchema);
  res.json(await getReplies(req.user.id, postIdOf(req), { cursor, limit }));
};

export const getBookmarksFeed = async (req: Request, res: Response): Promise<void> => {
  const { cursor, limit, query } = getValidated(res, "query", bookmarksQuerySchema);
  res.json(await getBookmarks(req.user.id, { cursor, limit }, query));
};

export const searchPostsHandler = async (req: Request, res: Response): Promise<void> => {
  const { cursor, limit, query } = getValidated(res, "query", postSearchQuerySchema);
  res.json(await searchPosts(req.user.id, query, { cursor, limit }));
};

export const getHashtagFeed = async (req: Request, res: Response): Promise<void> => {
  const { tag } = getValidated(res, "params", hashtagParamsSchema);
  const { cursor, limit } = getValidated(res, "query", repliesQuerySchema);
  res.json({ tag, ...(await getHashtagPosts(req.user.id, tag, { cursor, limit })) });
};

export const getTrendingTopics = async (_req: Request, res: Response): Promise<void> => {
  res.json({ topics: await getTrends() });
};

export const getUserPosts = async (req: Request, res: Response): Promise<void> => {
  const { tab, cursor, limit } = getValidated(res, "query", userPostsQuerySchema);
  const handler = typeof req.params.handler === "string" ? req.params.handler : "";
  res.json(await getProfilePosts(req.user.id, handler, tab, { cursor, limit }));
};

export const createPostHandler = async (req: Request, res: Response): Promise<void> => {
  const input = getValidated(res, "body", createPostBodySchema);
  if (input.media?.length) assertNotDemo(req, "The demo account can't attach media");
  const post = await createPost({ id: req.user.id, username: req.user.username }, input);
  res.status(201).json(post);
};

export const editPostHandler = async (req: Request, res: Response): Promise<void> => {
  const { content } = getValidated(res, "body", editPostSchema);
  res.json(await editPost({ id: req.user.id, username: req.user.username }, postIdOf(req), content));
};

export const deletePostHandler = async (req: Request, res: Response): Promise<void> => {
  await deletePost(req.user.id, postIdOf(req));
  res.status(204).end();
};

/** Legacy `DELETE /api/post/:id/delete` → 200 `{ success: true }`. */
export const legacyDeletePostHandler = async (req: Request, res: Response): Promise<void> => {
  await deletePost(req.user.id, postIdOf(req));
  res.json({ success: true });
};

export const reportPostHandler = async (req: Request, res: Response): Promise<void> => {
  const { reason } = getValidated(res, "body", reportSchema);
  await reportPost(req.user.id, postIdOf(req), reason);
  res.status(201).json({ success: true });
};

export const setInteraction =
  (kind: InteractionKind, mode: "add" | "remove" | "toggle") =>
  async (req: Request, res: Response): Promise<void> => {
    const postId = postIdOf(req);
    const run = mode === "add" ? addInteraction : mode === "remove" ? removeInteraction : toggleInteraction;
    res.json(toInteractionResponse(kind, await run(req.user.id, postId, kind)));
  };

export const listInteractors =
  (kind: InteractorKind) =>
  async (req: Request, res: Response): Promise<void> => {
    const { cursor, limit } = getValidated(res, "query", postInteractionUsersQuerySchema);
    res.json(await getInteractors(req.user.id, postIdOf(req), kind, { cursor, limit }));
  };
