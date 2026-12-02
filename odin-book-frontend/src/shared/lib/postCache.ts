import type { InfiniteData, QueryClient, QueryKey } from "@tanstack/react-query";
import type { FeedItem, Post } from "@shared/types";
import { queryKeys } from "../api/queryKeys";

/**
 * Cache helpers for everything under the `["posts"]` root (FE-02, FE-04).
 *
 * A post can appear in many caches at once: both home feeds (possibly several times, as the
 * original and as reposts), the detail entry, a thread's `parentPost` and replies, every profile
 * tab, bookmarks, search, hashtag feeds — and inside other posts as `quotedPost`. These helpers walk
 * every shape stored under the root so one call keeps all copies coherent.
 *
 * Shapes handled:
 * - `Post` (detail queries);
 * - `InfiniteData<{ posts: Post[]; parentPost?: Post; … }>` (every list);
 * anything else is returned unchanged.
 */

type PostsPage = { posts: Post[]; parentPost?: Post } & Record<string, unknown>;
type PostsInfinite = InfiniteData<PostsPage>;

export type PostUpdater = (post: Post) => Post;

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null;

export const isPost = (value: unknown): value is Post =>
  isObject(value) && typeof value.id === "string" && "author" in value && "_count" in value;

const isPostsInfinite = (value: unknown): value is PostsInfinite =>
  isObject(value) &&
  Array.isArray(value.pages) &&
  value.pages.every((page) => isObject(page) && Array.isArray(page.posts));

/** Applies `updater` to `post` if it matches, and to its quoted copy if that matches. */
const patchPost = (post: Post, postId: string, updater: PostUpdater): Post => {
  let next = post.id === postId ? updater(post) : post;
  if (next.quotedPost && next.quotedPost.id === postId) {
    // Keep the outer post's own identity; only the embedded copy changes.
    next = { ...next, quotedPost: updater(next.quotedPost) };
  }
  return next;
};

const mapPostsData = (data: unknown, mapPost: (post: Post) => Post): unknown => {
  if (isPostsInfinite(data)) {
    let changed = false;
    const pages = data.pages.map((page) => {
      let pageChanged = false;
      const posts = page.posts.map((post) => {
        const next = mapPost(post);
        if (next !== post) pageChanged = true;
        return next;
      });
      const parentPost = page.parentPost ? mapPost(page.parentPost) : page.parentPost;
      if (parentPost !== page.parentPost) pageChanged = true;
      if (!pageChanged) return page;
      changed = true;
      return { ...page, posts, ...(page.parentPost ? { parentPost } : {}) };
    });
    return changed ? { ...data, pages } : data;
  }
  if (isPost(data)) return mapPost(data);
  return data;
};

/**
 * Updates every cached copy of a post (including `quotedPost` copies inside other posts and a
 * thread's `parentPost`). The updater must return the same object when nothing changes.
 */
export const updatePostEverywhere = (queryClient: QueryClient, postId: string, updater: PostUpdater): void => {
  queryClient.setQueriesData({ queryKey: queryKeys.posts.all }, (data: unknown) =>
    mapPostsData(data, (post) => patchPost(post, postId, updater)),
  );
};

/** Replaces the content-level fields of every cached copy with the server's version. */
export const replacePostEverywhere = (queryClient: QueryClient, fresh: Post): void => {
  updatePostEverywhere(queryClient, fresh.id, (post) => ({
    ...post,
    ...fresh,
    // Keep timeline metadata (feedItemId/eventAt/repostedBy) that `fresh` doesn't carry.
  }));
};

/**
 * Removes a deleted post from every list, drops its detail entry, and turns embedded copies into
 * the "This post is unavailable" placeholder (D3).
 */
export const removePostEverywhere = (queryClient: QueryClient, postId: string): void => {
  queryClient.setQueriesData({ queryKey: queryKeys.posts.all }, (data: unknown) => {
    if (isPostsInfinite(data)) {
      let changed = false;
      const pages = data.pages.map((page) => {
        const posts = page.posts.filter((post) => post.id !== postId);
        if (posts.length !== page.posts.length) changed = true;
        return posts.length !== page.posts.length ? { ...page, posts } : page;
      });
      const next = changed ? { ...data, pages } : data;
      return mapPostsData(next, (post) => unquote(post, postId));
    }
    if (isPost(data)) return unquote(data, postId);
    return data;
  });
  queryClient.removeQueries({ queryKey: queryKeys.posts.detail(postId), exact: true });
  queryClient.removeQueries({ queryKey: queryKeys.posts.replies(postId), exact: true });
};

const unquote = (post: Post, postId: string): Post =>
  post.quotedPost?.id === postId ? { ...post, quotedPost: null, quoteUnavailable: true } : post;

/** Removes timeline entries matching `predicate` (e.g. the viewer's repost after an undo). */
export const removeFeedItems = (
  queryClient: QueryClient,
  queryKey: QueryKey,
  predicate: (item: FeedItem) => boolean,
): void => {
  queryClient.setQueriesData({ queryKey }, (data: unknown) => {
    if (!isPostsInfinite(data)) return data;
    let changed = false;
    const pages = data.pages.map((page) => {
      const posts = page.posts.filter((post) => !("feedItemId" in post && predicate(post as FeedItem)));
      if (posts.length === page.posts.length) return page;
      changed = true;
      return { ...page, posts };
    });
    return changed ? { ...data, pages } : data;
  });
};

/**
 * Inserts a post at the top of the first page of a list (if that list is cached). Entries with the
 * same `feedItemId`/`id` are not duplicated.
 */
export const prependToList = <T extends Post>(queryClient: QueryClient, queryKey: QueryKey, item: T): void => {
  queryClient.setQueryData(queryKey, (data: unknown) => {
    if (!isPostsInfinite(data) || data.pages.length === 0) return data;
    const key = (post: Post) => ("feedItemId" in post ? (post as FeedItem).feedItemId : post.id);
    const itemKey = key(item);
    if (data.pages.some((page) => page.posts.some((post) => key(post) === itemKey))) return data;
    const [first, ...rest] = data.pages;
    return { ...data, pages: [{ ...first, posts: [item, ...first.posts] }, ...rest] };
  });
};

/** Wraps a freshly created post as a timeline entry (same shape the API returns). */
export const toFeedItem = (post: Post): FeedItem => ({
  ...post,
  feedItemId: `post:${post.id}`,
  eventAt: post.createdAt,
  repostedBy: null,
});

export type PostsSnapshot = Array<[QueryKey, unknown]>;

/** Every cache under `["posts"]`, for a full rollback after a failed optimistic update. */
export const snapshotPosts = (queryClient: QueryClient): PostsSnapshot =>
  queryClient.getQueriesData({ queryKey: queryKeys.posts.all });

export const restorePosts = (queryClient: QueryClient, snapshot: PostsSnapshot | undefined): void => {
  snapshot?.forEach(([queryKey, data]) => queryClient.setQueryData<unknown>(queryKey, data));
};

/** Finds any cached copy of a post (detail first, then lists and quoted copies). */
export const findCachedPost = (queryClient: QueryClient, postId: string): Post | undefined => {
  const detail = queryClient.getQueryData<Post>(queryKeys.posts.detail(postId));
  if (detail) return detail;
  for (const [, data] of queryClient.getQueriesData({ queryKey: queryKeys.posts.all })) {
    let found: Post | undefined;
    mapPostsData(data, (post) => {
      if (!found) {
        if (post.id === postId) found = post;
        else if (post.quotedPost?.id === postId) found = post.quotedPost;
      }
      return post;
    });
    if (found) return found;
  }
  return undefined;
};
