import type {
  BookmarkStateResponse,
  CreatePostInput,
  FeedResponse,
  HashtagPostsResponse,
  LikeStateResponse,
  Post,
  PostListResponse,
  ProfileTab,
  RepliesResponse,
  RepostStateResponse,
  SuccessResponse,
  TrendsResponse,
  UserPostsResponse,
} from "@shared/types";
import { apiFetch } from "../../../shared/api/authenticatedFetch";
import { normalizeTag } from "../../../shared/api/queryKeys";

/** Posts API (contract v2, PLAN.md §3 "Posts"). Every reader accepts TanStack's `signal`. */

type Cursor = string | null | undefined;
interface ListArgs {
  cursor?: Cursor;
  signal?: AbortSignal;
}

export type HomeFeedType = "for-you" | "following";

export const fetchFeed = ({ feedType, cursor, signal }: ListArgs & { feedType: HomeFeedType }) =>
  apiFetch<FeedResponse>("/api/post", { query: { feedType, cursor }, signal });

export const fetchBookmarks = ({ query, cursor, signal }: ListArgs & { query?: string }) =>
  apiFetch<PostListResponse>("/api/post/bookmarks", {
    query: { query: query?.trim() || undefined, cursor },
    signal,
  });

export const fetchPost = (postId: string, signal?: AbortSignal) =>
  apiFetch<Post>(`/api/post/${encodeURIComponent(postId)}`, { signal });

export const fetchReplies = ({ postId, cursor, signal }: ListArgs & { postId: string }) =>
  apiFetch<RepliesResponse>(`/api/post/${encodeURIComponent(postId)}/replies`, {
    query: { cursor },
    signal,
  });

export const fetchUserPosts = ({ handle, tab, cursor, signal }: ListArgs & { handle: string; tab: ProfileTab }) =>
  apiFetch<UserPostsResponse>(`/api/post/user/${encodeURIComponent(handle)}`, {
    query: { tab, cursor },
    signal,
  });

export const fetchHashtagPosts = ({ tag, cursor, signal }: ListArgs & { tag: string }) =>
  apiFetch<HashtagPostsResponse>(`/api/post/tag/${encodeURIComponent(normalizeTag(tag))}`, {
    query: { cursor },
    signal,
  });

export const searchPosts = ({ query, cursor, signal }: ListArgs & { query: string }) =>
  apiFetch<PostListResponse>("/api/post/search", { query: { query: query.trim(), cursor }, signal });

export const fetchTrends = (signal?: AbortSignal) => apiFetch<TrendsResponse>("/api/post/trends", { signal });

export const createPost = (body: CreatePostInput, signal?: AbortSignal) =>
  apiFetch<Post>("/api/post", { method: "POST", body, signal });

export const editPost = (postId: string, content: string) =>
  apiFetch<Post>(`/api/post/${encodeURIComponent(postId)}`, { method: "PATCH", body: { content } });

export const deletePost = (postId: string) =>
  apiFetch<null>(`/api/post/${encodeURIComponent(postId)}`, { method: "DELETE" });

export const reportPost = (postId: string, reason?: string) =>
  apiFetch<SuccessResponse>(`/api/post/${encodeURIComponent(postId)}/report`, {
    method: "POST",
    body: reason ? { reason } : {},
  });

export type InteractionKind = "like" | "repost" | "bookmark";

export interface InteractionState {
  active: boolean;
  count: number;
}

/** Idempotent `PUT` (on) / `DELETE` (off) → the resulting state (D6). */
export const setInteraction = async (
  postId: string,
  kind: InteractionKind,
  active: boolean,
): Promise<InteractionState> => {
  const path = `/api/post/${encodeURIComponent(postId)}/${kind}`;
  const method = active ? "PUT" : "DELETE";
  switch (kind) {
    case "like": {
      const res = await apiFetch<LikeStateResponse>(path, { method });
      return { active: res.liked, count: res.likeCount };
    }
    case "repost": {
      const res = await apiFetch<RepostStateResponse>(path, { method });
      return { active: res.reposted, count: res.repostCount };
    }
    case "bookmark": {
      const res = await apiFetch<BookmarkStateResponse>(path, { method });
      return { active: res.bookmarked, count: res.bookmarkCount };
    }
  }
};
