import { useCallback, useMemo, useState } from "react";
import { usePostsFeed } from "../features/posts/hooks/usePosts";
import useTitle from "../hooks/useTitle";
import Post from "../components/Post";
import { PostSkeletonLoader } from "../components/LoadingSkeleton";
import CreatePost from "../features/posts/components/CreatePost";
import VirtualizedPostList from "../components/VirtualizedPostList";
import type { FeedType, Post as PostType } from "../shared/types";

export default function Home() {
  const [feedType, setFeedType] = useState<FeedType>("for-you");
  const {
    status,
    fetchNextPage,
    hasNextPage,
    data,
    isFetchingNextPage,
    error,
  } = usePostsFeed(feedType);

  useTitle("Home / Odin Book");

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
      <header className="sticky top-0 z-10 grid h-14 grid-cols-2 border-b border-white/10 bg-black/80 backdrop-blur">
        <button
          type="button"
          aria-pressed={feedType === "for-you"}
          className={`relative text-sm font-bold transition-colors ${
            feedType === "for-you" ? "text-white" : "text-gray-secondary"
          }`}
          onClick={() => setFeedType("for-you")}
        >
          For you
          {feedType === "for-you" && (
            <span className="absolute inset-x-1/4 bottom-0 h-1 rounded-full bg-btn-blue" />
          )}
        </button>
        <button
          type="button"
          aria-pressed={feedType === "following"}
          className={`relative text-sm font-bold transition-colors ${
            feedType === "following" ? "text-white" : "text-gray-secondary"
          }`}
          onClick={() => setFeedType("following")}
        >
          Following
          {feedType === "following" && (
            <span className="absolute inset-x-1/4 bottom-0 h-1 rounded-full bg-btn-blue" />
          )}
        </button>
      </header>
      <CreatePost />
      {status === "error" && (
        <div className="flex justify-center pt-12 text-sm text-red-400">
          {error?.message || "Could not load posts"}
        </div>
      )}
      {status !== "error" && (status === "pending" || !data) ? (
        <PostSkeletonLoader />
      ) : (
        <VirtualizedPostList
          items={posts}
          renderItem={renderPost}
          hasNextPage={hasNextPage}
          isFetchingNextPage={isFetchingNextPage}
          fetchNextPage={fetchNextPage}
          endText="No more posts to load"
          emptyText="Nothing here yet. Follow some people!"
        />
      )}
    </>
  );
}
