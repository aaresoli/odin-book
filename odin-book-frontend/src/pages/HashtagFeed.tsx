import { useCallback, useMemo } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { ArrowLeft } from "lucide-react";
import { useHashtagPosts } from "../features/posts/hooks/usePosts";
import useTitle from "../hooks/useTitle";
import Post from "../components/Post";
import VirtualizedPostList from "../components/VirtualizedPostList";
import { PostSkeletonLoader } from "../components/LoadingSkeleton";
import QueryErrorState from "../components/QueryErrorState";
import type { Post as PostType } from "../shared/types";

export default function HashtagFeed() {
  const { tag } = useParams<{ tag: string }>();
  const navigate = useNavigate();
  useTitle(tag ? `#${tag} / Odin Book` : "Trending");

  const {
    status,
    fetchNextPage,
    hasNextPage,
    data,
    isFetchingNextPage,
    error,
    refetch,
  } = useHashtagPosts(tag ?? "");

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
      <header className="sticky top-0 z-10 flex h-14 items-center gap-3 border-b border-white/10 bg-black/80 pl-2 backdrop-blur">
        <button
          type="button"
          aria-label="Go back"
          className="rounded-full p-2 hover:bg-white/10"
          onClick={() => navigate(-1)}
        >
          <ArrowLeft color="white" size={20} />
        </button>
        <div className="flex flex-col">
          <h1 className="text-[21px] font-bold text-white">#{tag}</h1>
          <span className="text-[13px] text-gray-secondary">
            Hashtag · Trending posts
          </span>
        </div>
      </header>
      {status === "error" ? (
        <QueryErrorState
          title={`Could not load #${tag}`}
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
          endText={`No more posts for #${tag}`}
          emptyText={`No posts tagged #${tag} yet`}
        />
      )}
    </>
  );
}
