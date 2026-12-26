import { useCallback, useEffect, useRef } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useSessionMutation } from "../../../shared/api/useSessionMutation";
import type { CreatePostInput, Post } from "@shared/types";
import { extractHashtags } from "@shared/limits";
import * as postsApi from "../api/postsApi";
import { ApiError } from "../../../shared/api/ApiError";
import { queryKeys } from "../../../shared/api/queryKeys";
import { uploadFile, type UploadedAsset } from "../../../shared/api/uploadsApi";
import { prependToList, toFeedItem, updatePostEverywhere } from "../../../shared/lib/postCache";
import { useLatest } from "../../../hooks/useLatest";
import useAuth from "../../auth/context/useAuth";

export interface ComposerMediaInput {
  /** Stable client id of the attachment (also keys upload progress). */
  key: string;
  file: File;
  alt: string;
}

export interface ComposerGifInput {
  url: string;
  alt?: string;
  width?: number;
  height?: number;
}

export interface ComposerSubmission {
  content: string;
  parentId?: string | null;
  quotedPostId?: string | null;
  media: ComposerMediaInput[];
  gif?: ComposerGifInput | null;
}

interface Options {
  /** Upload progress per attachment key (0–1). */
  onProgress?: (key: string, fraction: number) => void;
}

const bump =
  (key: "replies" | "quotes") =>
  (post: Post): Post => ({
    ...post,
    _count: { ...post._count, [key]: (post._count[key] ?? 0) + 1 },
  });

/**
 * The whole composer submit as **one** mutation (FE-10): parallel signed uploads with progress,
 * shared-schema validation, then `POST /api/post`. `isPending` covers the uploads, so the form
 * can't be submitted twice. Uploaded assets are remembered per attachment, so retrying after a
 * failed create doesn't upload again. `cancel()` aborts in-flight uploads (e.g. composer closed).
 *
 * On success the new post is inserted into the caches it belongs to (FE-04) instead of
 * refetching them; lists that can't be patched are marked stale.
 */
export const useCreatePost = ({ onProgress }: Options = {}) => {
  const queryClient = useQueryClient();
  const { user } = useAuth();
  const abortRef = useRef<AbortController | null>(null);
  const uploadedRef = useRef(new Map<string, UploadedAsset>());
  const progressRef = useLatest(onProgress);

  useEffect(() => () => abortRef.current?.abort(), []);

  const mutation = useSessionMutation<Post, Error, ComposerSubmission>({
    mutationFn: async ({ content, parentId, quotedPostId, media, gif }) => {
      abortRef.current?.abort();
      const controller = new AbortController();
      abortRef.current = controller;
      const { signal } = controller;

      const uploaded = await Promise.all(
        media.map(async (item) => {
          const cached = uploadedRef.current.get(item.key);
          if (cached) return { item, asset: cached };
          const asset = await uploadFile(item.file, {
            purpose: "post",
            signal,
            onProgress: (fraction) => progressRef.current?.(item.key, fraction),
          });
          uploadedRef.current.set(item.key, asset);
          return { item, asset };
        }),
      );

      const body: CreatePostInput = {
        content: content.trim() || undefined,
        parentId: parentId ?? undefined,
        quotedPostId: quotedPostId ?? undefined,
        media: uploaded.length
          ? uploaded.map(({ item, asset }) => ({
              publicId: asset.publicId,
              type: asset.resourceType === "video" ? ("VIDEO" as const) : ("IMAGE" as const),
              alt: item.alt.trim() || undefined,
              width: asset.width,
              height: asset.height,
            }))
          : undefined,
        gif: gif
          ? { url: gif.url, alt: gif.alt?.trim() || undefined, width: gif.width, height: gif.height }
          : undefined,
      };

      // Loaded on submit: keeps the validation library out of the first page load.
      const { createPostSchema } = await import("@shared/schemas/posts");
      const parsed = createPostSchema.safeParse(body);
      if (!parsed.success) {
        throw new ApiError({
          status: 400,
          code: "validation_error",
          message: parsed.error.issues[0]?.message ?? "Check your post and try again.",
        });
      }
      return postsApi.createPost(parsed.data, signal);
    },
    onSuccess: (post) => {
      uploadedRef.current.clear();
      const handle = user?.handler;

      if (post.parentId) {
        prependToList(queryClient, queryKeys.posts.replies(post.parentId), post);
        updatePostEverywhere(queryClient, post.parentId, bump("replies"));
        if (handle) {
          void queryClient.invalidateQueries({
            queryKey: queryKeys.posts.user(handle, "replies"),
            refetchType: "none",
          });
        }
      } else {
        const item = toFeedItem(post);
        prependToList(queryClient, queryKeys.posts.feed("for-you"), item);
        prependToList(queryClient, queryKeys.posts.feed("following"), item);
        if (handle) {
          prependToList(queryClient, queryKeys.posts.user(handle, "posts"), item);
          if (post.media.length > 0) prependToList(queryClient, queryKeys.posts.user(handle, "media"), post);
        }
      }
      if (post.quotedPostId) updatePostEverywhere(queryClient, post.quotedPostId, bump("quotes"));

      extractHashtags(post.content).forEach(
        (tag) => void queryClient.invalidateQueries({ queryKey: queryKeys.posts.tag(tag), refetchType: "none" }),
      );
      void queryClient.invalidateQueries({ queryKey: queryKeys.posts.searchAll, refetchType: "none" });
      void queryClient.invalidateQueries({ queryKey: queryKeys.trends.all, refetchType: "none" });
      if (handle) void queryClient.invalidateQueries({ queryKey: queryKeys.users.profile(handle) });
    },
  });

  const cancel = useCallback(() => {
    abortRef.current?.abort();
    abortRef.current = null;
  }, []);

  /** Forget uploaded assets for attachments that were removed. */
  const forget = useCallback((key: string) => {
    uploadedRef.current.delete(key);
  }, []);

  return { ...mutation, cancel, forget };
};

export default useCreatePost;
