import { useCallback, useMemo, useState } from "react";
import { Search } from "lucide-react";
import { useBookmarksFeed } from "../features/posts/hooks/usePosts";
import useTitle from "../hooks/useTitle";
import Post from "../components/Post";
import useAuth from "../features/auth/context/useAuth";
import { PostSkeletonLoader } from "../components/LoadingSkeleton";
import VirtualizedPostList from "../components/VirtualizedPostList";
import QueryErrorState from "../components/QueryErrorState";
import useDebouncedValue from "../hooks/useDebouncedValue";
import { formatHandle } from "../utils/formatJoinDate";
import type { Post as PostType } from "../shared/types";

export default function Bookmarks() {
  const [filter, setFilter] = useState("");
  const debouncedFilter = useDebouncedValue(filter.trim(), 250);
  const { user } = useAuth();
  const {
    status,
    fetchNextPage,
    hasNextPage,
    data,
    isFetchingNextPage,
    error,
    refetch,
  } = useBookmarksFeed(debouncedFilter);
  useTitle("Bookmarks / Odin Book");

  const posts = useMemo(
    () => data?.pages.flatMap((page) => page.posts) ?? [],
    [data],
  );
  const renderPost = useCallback(
    (post: PostType) => <Post post={post} key={post.id} />,
    [],
  );

  return (
    <>
      <header className="sticky top-0 z-10 flex h-28 items-center border-b border-white/10 bg-black/80 p-4 backdrop-blur">
        <div className="flex w-full flex-col">
          <h1 className="text-[21px] font-bold leading-tight text-white">
            Bookmarks
          </h1>
          {user && (
            <span className="text-[13px] leading-tight text-gray-secondary">
              {formatHandle(user.handler)}
            </span>
          )}
          <div className="relative mt-4 w-full">
            <Search
              size={16}
              className="absolute left-3 top-3"
              color="#71767B"
            />
            <input
              type="search"
              aria-label="Search bookmarks"
              autoComplete="off"
              value={filter}
              onChange={(event) => setFilter(event.target.value)}
              placeholder="Search bookmarks"
              className="h-10 w-full rounded-full border border-gray-secondary bg-black px-9 text-sm text-white outline-none placeholder:text-gray-secondary focus:border-btn-blue"
            />
          </div>
        </div>
      </header>
      <div>
        {status === "error" ? (
          <QueryErrorState
            title="Bookmarks are unavailable"
            message={error?.message}
            onRetry={() => void refetch()}
          />
        ) : status === "pending" || !data ? (
          <PostSkeletonLoader />
        ) : (
          <VirtualizedPostList
            items={posts}
            renderItem={renderPost}
            hasNextPage={hasNextPage}
            isFetchingNextPage={isFetchingNextPage}
            fetchNextPage={fetchNextPage}
            endText="No more bookmarks"
            emptyText={
              debouncedFilter
                ? `No bookmarks match “${debouncedFilter}”`
                : "No bookmarks yet. Save posts to find them here."
            }
          />
        )}
      </div>
    </>
  );
}
