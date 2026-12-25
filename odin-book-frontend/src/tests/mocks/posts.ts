import { HttpResponse, http } from "msw";
import type { FeedItem, Post, PublicUserSummary } from "@shared/types";
import { apiPath, regularUser } from "./fixtures";

export const viewer: PublicUserSummary = {
  id: regularUser.id,
  username: regularUser.username,
  handler: regularUser.handler,
  avatar: null,
};

export const author: PublicUserSummary = {
  id: "33333333-3333-4333-8333-333333333333",
  username: "Grace Hopper",
  handler: "grace",
  avatar: null,
};

let counter = 0;
const uuid = () => {
  counter += 1;
  return `aaaaaaaa-aaaa-4aaa-8aaa-${String(counter).padStart(12, "0")}`;
};

export const makePost = (overrides: Partial<Post> = {}): Post => {
  const id = overrides.id ?? uuid();
  const by = overrides.author ?? author;
  return {
    id,
    content: "Hello #World from @grace https://example.com/docs.",
    createdAt: "2026-11-30T12:00:00.000Z",
    editedAt: null,
    authorId: by.id,
    author: by,
    parentId: null,
    quotedPostId: null,
    quotedPost: null,
    quoteUnavailable: false,
    media: [],
    viewCount: 3,
    _count: { likes: 2, replies: 1, reposts: 0, bookmarks: 0, quotes: 0 },
    viewer: { liked: false, reposted: false, bookmarked: false },
    ...overrides,
  };
};

export const asFeedItem = (post: Post, repostedBy: PublicUserSummary | null = null): FeedItem => ({
  ...post,
  feedItemId: repostedBy ? `repost:${post.id}:${repostedBy.id}` : `post:${post.id}`,
  eventAt: post.createdAt,
  repostedBy,
});

export const infinite = <T>(posts: T[], extra: Record<string, unknown> = {}) => ({
  pages: [{ posts, nextCursor: null, ...extra }],
  pageParams: [undefined],
});

/** Feed handler serving `posts` for both home timelines. */
export const feedHandler = (posts: FeedItem[]) =>
  http.get(apiPath("/api/post"), ({ request }) =>
    HttpResponse.json({
      posts,
      nextCursor: null,
      feedType: (new URL(request.url).searchParams.get("feedType") ?? "for-you") as "for-you",
    }),
  );
