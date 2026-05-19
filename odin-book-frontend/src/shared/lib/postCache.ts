import type { QueryClient, QueryFilters, QueryKey } from "@tanstack/react-query";
import type { Post } from "../types";

interface InfiniteData<T> {
  pages: T[];
  pageParams: unknown[];
}

interface PostsPage {
  posts: Post[];
  nextCursor?: string | null;
  [key: string]: unknown;
}

type PostUpdater = (post: Post) => Post;

const updatePostInCollection = (
  posts: Post[],
  postId: string,
  updater: PostUpdater,
): Post[] =>
  posts.map((post) => {
    if (post.id === postId) {
      return updater(post);
    }

    if (post.quotedPost?.id === postId) {
      return { ...post, quotedPost: updater(post.quotedPost) };
    }

    return post;
  });

export const setPostAcrossInfiniteData = (
  queryClient: QueryClient,
  filters: QueryFilters,
  postId: string,
  updater: PostUpdater,
): void => {
  queryClient.setQueriesData<InfiniteData<PostsPage> | undefined>(
    filters,
    (oldData) => {
      if (!oldData?.pages) return oldData;
      return {
        ...oldData,
        pages: oldData.pages.map((page) => ({
          ...page,
          posts: updatePostInCollection(page.posts || [], postId, updater),
        })),
      };
    },
  );
};

export const removePostAcrossInfiniteData = (
  queryClient: QueryClient,
  filters: QueryFilters,
  postId: string,
): void => {
  queryClient.setQueriesData<InfiniteData<PostsPage> | undefined>(
    filters,
    (oldData) => {
      if (!oldData?.pages) return oldData;
      return {
        ...oldData,
        pages: oldData.pages.map((page) => ({
          ...page,
          posts: (page.posts || []).filter((post) => post.id !== postId),
        })),
      };
    },
  );
};

export const prependPostToFeed = (
  queryClient: QueryClient,
  queryKey: QueryKey,
  post: Post,
): void => {
  queryClient.setQueryData<InfiniteData<PostsPage> | undefined>(queryKey, (oldData) => {
    if (!oldData?.pages?.length) return oldData;
    return {
      ...oldData,
      pages: oldData.pages.map((page, index) =>
        index === 0 ? { ...page, posts: [post, ...(page.posts || [])] } : page,
      ),
    };
  });
};
