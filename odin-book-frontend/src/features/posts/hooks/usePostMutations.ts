import { useCallback } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useSessionMutation } from "../../../shared/api/useSessionMutation";
import { toast } from "@/shared/lib/toast";
import type { Post } from "@shared/types";
import { extractHashtags } from "@shared/limits";
import * as postsApi from "../api/postsApi";
import type { InteractionKind, InteractionState } from "../api/postsApi";
import { queryKeys } from "../../../shared/api/queryKeys";
import { cancelRefetches } from "../../../shared/api/cancelRefetches";
import { getErrorMessage } from "../../../shared/api/ApiError";
import useAuth from "../../auth/context/useAuth";
import {
  removeFeedItems,
  removePostEverywhere,
  replacePostEverywhere,
  updatePostEverywhere,
} from "../../../shared/lib/postCache";

const FLAG = { like: "liked", repost: "reposted", bookmark: "bookmarked" } as const;
const COUNT = { like: "likes", repost: "reposts", bookmark: "bookmarks" } as const;

/** Sets the viewer flag and count of one interaction; returns the same object if unchanged. */
export const applyInteraction = (post: Post, kind: InteractionKind, active: boolean, count?: number): Post => {
  const flag = FLAG[kind];
  const countKey = COUNT[kind];
  const current = post._count[countKey] ?? 0;
  const nextCount = count ?? (post.viewer[flag] === active ? current : Math.max(0, current + (active ? 1 : -1)));
  if (post.viewer[flag] === active && current === nextCount) return post;
  return {
    ...post,
    viewer: { ...post.viewer, [flag]: active },
    _count: { ...post._count, [countKey]: nextCount },
  };
};

const adjustCount =
  (key: keyof Post["_count"], delta: number) =>
  (post: Post): Post => ({
    ...post,
    _count: { ...post._count, [key]: Math.max(0, (post._count[key] ?? 0) + delta) },
  });

interface InteractionVariables {
  postId: string;
  kind: InteractionKind;
  active: boolean;
  /** What the viewer saw before the click; restored for this post only on failure (R2-01). */
  previous: { active: boolean; count: number };
}

const INTERACTION_KEY = ["posts", "interaction"] as const;

/**
 * Like / repost / bookmark with optimistic updates across every cached copy of the post (FE-02).
 *
 * - Idempotent `PUT`/`DELETE`; the server's resulting state and count are written back everywhere.
 * - On error only this post's flag and count are rolled back, so overlapping interactions on other
 *   posts keep their confirmed state (R2-01).
 * - `toggle` ignores clicks while the same post+kind request is in flight (double-click guard),
 *   across every card showing that post.
 */
export const usePostInteraction = () => {
  const queryClient = useQueryClient();
  const { user } = useAuth();

  const mutation = useSessionMutation<InteractionState, Error, InteractionVariables>({
    mutationKey: INTERACTION_KEY,
    mutationFn: ({ postId, kind, active }) => postsApi.setInteraction(postId, kind, active),
    onMutate: async ({ postId, kind, active }) => {
      await cancelRefetches(queryClient, queryKeys.posts.all);
      updatePostEverywhere(queryClient, postId, (post) => applyInteraction(post, kind, active));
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
    onError: (error, { postId, kind, previous }) => {
      updatePostEverywhere(queryClient, postId, (post) =>
        applyInteraction(post, kind, previous.active, previous.count),
      );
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
      const active = post.viewer[FLAG[kind]];
      mutate({ postId: post.id, kind, active: !active, previous: { active, count: post._count[COUNT[kind]] ?? 0 } });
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

  return useSessionMutation<null, Error, Post>({
    mutationFn: (post) => postsApi.deletePost(post.id),
    onSuccess: (_data, post) => {
      void cancelRefetches(queryClient, queryKeys.posts.all);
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

  return useSessionMutation<Post, Error, { post: Post; content: string }>({
    mutationFn: ({ post, content }) => postsApi.editPost(post.id, content),
    onMutate: async ({ post, content }) => {
      await cancelRefetches(queryClient, queryKeys.posts.all);
      updatePostEverywhere(queryClient, post.id, (current) => ({ ...current, content }));
    },
    onSuccess: (fresh, { post }) => {
      replacePostEverywhere(queryClient, fresh);
      toast.success("Post updated");
      const tags = new Set([...extractHashtags(post.content), ...extractHashtags(fresh.content)]);
      tags.forEach(
        (tag) => void queryClient.invalidateQueries({ queryKey: queryKeys.posts.tag(tag), refetchType: "none" }),
      );
      void queryClient.invalidateQueries({ queryKey: queryKeys.posts.searchAll, refetchType: "none" });
    },
    // Only this post's text goes back (R2-01).
    onError: (_error, { post }) =>
      updatePostEverywhere(queryClient, post.id, (current) => ({
        ...current,
        content: post.content,
        editedAt: post.editedAt,
      })),
  });
};

export const useReportPost = () =>
  useSessionMutation<unknown, Error, { postId: string; reason?: string }>({
    mutationFn: ({ postId, reason }) => postsApi.reportPost(postId, reason),
    onSuccess: () => toast.success("Thanks — we'll take a look at this post."),
    onError: (error) => toast.error(getErrorMessage(error, "Couldn't send the report.")),
  });
