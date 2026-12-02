import { useCallback } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import type { Post } from "@shared/types";
import { extractHashtags } from "@shared/schemas/common";
import * as postsApi from "../api/postsApi";
import type { InteractionKind, InteractionState } from "../api/postsApi";
import { queryKeys } from "../../../shared/api/queryKeys";
import { getErrorMessage } from "../../../shared/api/ApiError";
import useAuth from "../../auth/context/useAuth";
import {
  removeFeedItems,
  removePostEverywhere,
  replacePostEverywhere,
  restorePosts,
  snapshotPosts,
  updatePostEverywhere,
  type PostsSnapshot,
} from "../../../shared/lib/postCache";

const FLAG = { like: "liked", repost: "reposted", bookmark: "bookmarked" } as const;
const COUNT = { like: "likes", repost: "reposts", bookmark: "bookmarks" } as const;

/** Sets the viewer flag and count of one interaction; returns the same object if unchanged. */
export const applyInteraction = (
  post: Post,
  kind: InteractionKind,
  active: boolean,
  count?: number,
): Post => {
  const flag = FLAG[kind];
  const countKey = COUNT[kind];
  const current = post._count[countKey] ?? 0;
  const nextCount =
    count ?? (post.viewer[flag] === active ? current : Math.max(0, current + (active ? 1 : -1)));
  if (post.viewer[flag] === active && current === nextCount) return post;
  return {
    ...post,
    viewer: { ...post.viewer, [flag]: active },
    _count: { ...post._count, [countKey]: nextCount },
  };
};

const adjustCount = (key: keyof Post["_count"], delta: number) => (post: Post): Post => ({
  ...post,
  _count: { ...post._count, [key]: Math.max(0, (post._count[key] ?? 0) + delta) },
});

interface InteractionVariables {
  postId: string;
  kind: InteractionKind;
  active: boolean;
}

const INTERACTION_KEY = ["posts", "interaction"] as const;

/**
 * Like / repost / bookmark with optimistic updates across every cached copy of the post (FE-02).
 *
 * - Idempotent `PUT`/`DELETE`; the server's resulting state and count are written back everywhere.
 * - Full snapshot of `["posts"]` restored on error.
 * - `toggle` ignores clicks while the same post+kind request is in flight (double-click guard),
 *   across every card showing that post.
 */
export const usePostInteraction = () => {
  const queryClient = useQueryClient();
  const { user } = useAuth();

  const mutation = useMutation<InteractionState, Error, InteractionVariables, { snapshot: PostsSnapshot }>({
    mutationKey: INTERACTION_KEY,
    mutationFn: ({ postId, kind, active }) => postsApi.setInteraction(postId, kind, active),
    onMutate: async ({ postId, kind, active }) => {
      await queryClient.cancelQueries({ queryKey: queryKeys.posts.all });
      const snapshot = snapshotPosts(queryClient);
      updatePostEverywhere(queryClient, postId, (post) => applyInteraction(post, kind, active));
      return { snapshot };
    },
    onSuccess: (state, { postId, kind }) => {
      updatePostEverywhere(queryClient, postId, (post) => applyInteraction(post, kind, state.active, state.count));
      const handle = user?.handler;
      // Lists whose membership changed are marked stale (refetched next time they're shown) rather
      // than refetched now, so the list on screen doesn't jump under the pointer.
      if (kind === "bookmark") {
        void queryClient.invalidateQueries({ queryKey: queryKeys.posts.bookmarksAll, refetchType: "none" });
      } else if (kind === "like" && handle) {
        void queryClient.invalidateQueries({ queryKey: queryKeys.posts.user(handle, "likes"), refetchType: "none" });
      } else if (kind === "repost") {
        if (!state.active && user) {
          const isMine = (item: { id: string; repostedBy: { id: string } | null }) =>
            item.id === postId && item.repostedBy?.id === user.id;
          removeFeedItems(queryClient, queryKeys.posts.feeds, isMine);
          if (handle) removeFeedItems(queryClient, queryKeys.posts.userAll(handle), isMine);
        }
        void queryClient.invalidateQueries({ queryKey: queryKeys.posts.feeds, refetchType: "none" });
        if (handle) {
          void queryClient.invalidateQueries({ queryKey: queryKeys.posts.user(handle, "posts"), refetchType: "none" });
        }
      }
    },
    onError: (error, _variables, context) => {
      restorePosts(queryClient, context?.snapshot);
      toast.error(getErrorMessage(error, "Couldn't update the post. Please try again."));
    },
  });

  const { mutate } = mutation;
  const toggle = useCallback(
    (post: Post, kind: InteractionKind) => {
      const inFlight = queryClient.isMutating({
        mutationKey: INTERACTION_KEY,
        predicate: (m) => {
          const vars = m.state.variables as InteractionVariables | undefined;
          return vars?.postId === post.id && vars.kind === kind;
        },
      });
      if (inFlight > 0) return;
      mutate({ postId: post.id, kind, active: !post.viewer[FLAG[kind]] });
    },
    [mutate, queryClient],
  );

  return { toggle };
};

/**
 * Delete (the caller confirms first, UX-16). The post leaves every cache once the server agreed,
 * so the confirm dialog can show progress and a failure leaves everything as it was (FE-04).
 */
export const useDeletePost = () => {
  const queryClient = useQueryClient();
  const { user } = useAuth();

  return useMutation<null, Error, Post>({
    mutationFn: (post) => postsApi.deletePost(post.id),
    onSuccess: (_data, post) => {
      void queryClient.cancelQueries({ queryKey: queryKeys.posts.all });
      removePostEverywhere(queryClient, post.id);
      if (post.parentId) updatePostEverywhere(queryClient, post.parentId, adjustCount("replies", -1));
      if (post.quotedPostId) updatePostEverywhere(queryClient, post.quotedPostId, adjustCount("quotes", -1));
      toast.success("Post deleted");
      if (user) void queryClient.invalidateQueries({ queryKey: queryKeys.users.profile(user.handler) });
      // Lists may hold it on pages that aren't cached yet; refresh them when next shown.
      void queryClient.invalidateQueries({ queryKey: queryKeys.posts.all, refetchType: "none" });
    },
    onError: (error) => {
      toast.error(getErrorMessage(error, "Couldn't delete the post."));
    },
  });
};

/** `PATCH /api/post/:id`; the caller shows errors inline. */
export const useEditPost = () => {
  const queryClient = useQueryClient();

  return useMutation<Post, Error, { post: Post; content: string }, { snapshot: PostsSnapshot }>({
    mutationFn: ({ post, content }) => postsApi.editPost(post.id, content),
    onMutate: async ({ post, content }) => {
      await queryClient.cancelQueries({ queryKey: queryKeys.posts.all });
      const snapshot = snapshotPosts(queryClient);
      updatePostEverywhere(queryClient, post.id, (current) => ({ ...current, content }));
      return { snapshot };
    },
    onSuccess: (fresh, { post }) => {
      replacePostEverywhere(queryClient, fresh);
      toast.success("Post updated");
      const tags = new Set([...extractHashtags(post.content), ...extractHashtags(fresh.content)]);
      tags.forEach((tag) =>
        void queryClient.invalidateQueries({ queryKey: queryKeys.posts.tag(tag), refetchType: "none" }),
      );
      void queryClient.invalidateQueries({ queryKey: queryKeys.posts.searchAll, refetchType: "none" });
    },
    onError: (_error, _vars, context) => restorePosts(queryClient, context?.snapshot),
  });
};

export const useReportPost = () =>
  useMutation<unknown, Error, { postId: string; reason?: string }>({
    mutationFn: ({ postId, reason }) => postsApi.reportPost(postId, reason),
    onSuccess: () => toast.success("Thanks — we'll take a look at this post."),
    onError: (error) => toast.error(getErrorMessage(error, "Couldn't send the report.")),
  });
