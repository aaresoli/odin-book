import { useCallback, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { usePostsFeed } from "../features/posts/hooks/usePosts";
import useTitle from "../hooks/useTitle";
import Post from "../components/Post";
import { PostSkeletonLoader } from "../components/LoadingSkeleton";
import CreatePost from "../features/posts/components/CreatePost";
import VirtualizedPostList from "../components/VirtualizedPostList";
import QueryErrorState from "../components/QueryErrorState";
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
    refetch,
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
      <header className="sticky top-0 z-10 border-b border-white/10 bg-black/85 backdrop-blur">
        <div className="border-b border-white/5 px-4 py-3">
          <h1 className="text-xl font-bold tracking-tight text-white">Home</h1>
        </div>
        <nav aria-label="Home feed" className="grid h-12 grid-cols-2">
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
        </nav>
      </header>
      <CreatePost />
      {status === "error" ? (
        <QueryErrorState
          title="Your feed is unavailable"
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
          endText="No more posts to load"
          emptyText={
            <div className="flex flex-col items-center">
              <p>
                {feedType === "following"
                  ? "Follow people to see their posts here."
                  : "Your feed is quiet. Find people and topics to explore."}
              </p>
              <Link to="/explore" className="x-btn-secondary mt-5">
                Explore Odin Book
              </Link>
            </div>
          }
        />
      )}
    </>
  );
}
