import { useCallback, useMemo, type ReactNode } from "react";
import type { FeedItem, Post } from "@shared/types";
import InfiniteList from "../../../components/InfiniteList";
import { PostSkeletonLoader } from "../../../components/LoadingSkeleton";
import { ErrorState } from "../../../components/ui/ErrorState";
import { getErrorMessage, isApiError } from "../../../shared/api/ApiError";
import PostCard from "./PostCard";

/** The subset of an infinite query result the list needs. */
export interface PostsQueryLike {
  data?: { pages: Array<{ posts: Array<Post | FeedItem> }> };
  isPending: boolean;
  isError: boolean;
  error: unknown;
  refetch: () => unknown;
  isRefetching: boolean;
  hasNextPage: boolean;
  isFetchingNextPage: boolean;
  isFetchNextPageError: boolean;
  fetchNextPage: () => unknown;
}

interface PostListProps {
  query: PostsQueryLike;
  /** Shown when the list loaded and is empty (never together with an error, UX-15). */
  empty: ReactNode;
  /** Number of rows to mount alongside the rest of the page on its first render. */
  firstCommitRows?: number;
  endText?: string;
  errorTitle?: string;
}

/**
 * A post list with honest states (FE-08): skeleton while loading, `ErrorState` + Retry when the
 * first load fails, `empty` when there's nothing, otherwise the list keyed by
 * `feedItemId`/`id` (FE-21). A failed *background* refetch keeps the list (the query client toasts).
 */
const PostList = ({ query, empty, firstCommitRows, endText, errorTitle = "Couldn't load posts." }: PostListProps) => {
  const posts = useMemo(() => query.data?.pages.flatMap((page) => page.posts) ?? [], [query.data]);
  const renderPost = useCallback((post: Post | FeedItem) => <PostCard post={post} />, []);
  const { fetchNextPage } = query;
  const loadMore = useCallback(() => void fetchNextPage(), [fetchNextPage]);

  if (query.isPending) return <PostSkeletonLoader />;
  if (query.isError && !query.data) {
    const description =
      isApiError(query.error) && query.error.code === "network_error"
        ? "Check your connection and try again."
        : getErrorMessage(query.error, "Please try again.");
    return (
      <ErrorState
        title={errorTitle}
        description={description}
        onRetry={() => void query.refetch()}
        retrying={query.isRefetching}
      />
    );
  }

  return (
    <InfiniteList
      items={posts}
      firstCommitRows={firstCommitRows}
      renderItem={renderPost}
      hasNextPage={query.hasNextPage}
      isFetchingNextPage={query.isFetchingNextPage}
      isFetchNextPageError={query.isFetchNextPageError}
      fetchNextPage={loadMore}
      endText={endText}
      emptyText={empty}
    />
  );
};

export default PostList;
