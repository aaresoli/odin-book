import { useCallback, useEffect, useMemo, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { ArrowLeft, BarChart3, Bookmark, Heart, Repeat2 } from "lucide-react";
import { usePostById, usePostReplies } from "../features/posts/hooks/usePosts";
import useTitle from "../hooks/useTitle";
import CreatePost from "../features/posts/components/CreatePost";
import Post from "../components/Post";
import Spinner from "../components/Spinner";
import VirtualizedPostList from "../components/VirtualizedPostList";
import { recordPostView } from "../features/posts/api/postsApi";
import useAuth from "../features/auth/context/useAuth";
import PostInteractorsSheet from "../components/PostInteractorsSheet";
import QueryErrorState from "../components/QueryErrorState";
import type { Post as PostType } from "../shared/types";

type Sheet = "likes" | "reposts" | "bookmarks" | null;

export default function PostView() {
  const { postId, handler } = useParams<{ postId: string; handler: string }>();
  const navigate = useNavigate();
  const { user } = useAuth();
  const [sheet, setSheet] = useState<Sheet>(null);

  const {
    data: parentPost,
    isLoading: isParentLoading,
    error: parentError,
    refetch: refetchParent,
  } = usePostById(postId ?? "");

  const {
    status,
    fetchNextPage,
    hasNextPage,
    data,
    isFetchingNextPage,
    error,
    refetch: refetchReplies,
  } = usePostReplies(postId ?? "");

  useTitle(`${handler}'s post`);

  const replies = useMemo(
    () => data?.pages.flatMap((page) => page.posts) ?? [],
    [data],
  );

  useEffect(() => {
    if (postId) {
      recordPostView(postId).catch(() => {
        // best-effort view tracking
      });
    }
  }, [postId]);

  const renderReply = useCallback(
    (post: PostType) => (
      <Post post={post} key={post.id} parentPostId={parentPost?.id} />
    ),
    [parentPost?.id],
  );

  if (status === "error" || parentError) {
    return (
      <QueryErrorState
        title="This conversation could not be loaded"
        message={error?.message || parentError?.message || "Unknown error"}
        onRetry={() => {
          void Promise.all([refetchParent(), refetchReplies()]);
        }}
      />
    );
  }
  if (isParentLoading || status === "pending" || !data || !parentPost) {
    return (
      <div className="flex justify-center pt-20">
        <Spinner />
      </div>
    );
  }
  const isAuthor = user?.id === parentPost.authorId;

  return (
    <>
      <header className="sticky top-0 z-10 flex h-14 items-center gap-3 border-b border-white/10 bg-black/80 pl-2 backdrop-blur">
        <button
          type="button"
          aria-label="Go back"
          className="rounded-full p-2 transition hover:bg-white/10"
          onClick={() => navigate(-1)}
        >
          <ArrowLeft color="white" size={20} />
        </button>
        <h1 className="text-[21px] font-bold text-white">Post</h1>
      </header>
      <div>
        <Post post={parentPost} isParentPost parentPostId={parentPost.id} />
        {isAuthor && (
          <section className="grid grid-cols-2 gap-3 border-b border-white/10 p-4 text-sm text-gray-secondary md:grid-cols-4">
            <AnalyticsCard
              Icon={BarChart3}
              label="Views"
              value={parentPost.viewCount ?? 0}
            />
            <AnalyticsCard
              Icon={Heart}
              label="Likes"
              value={parentPost._count.likes}
              onClick={() => setSheet("likes")}
            />
            <AnalyticsCard
              Icon={Repeat2}
              label="Reposts"
              value={parentPost._count.reposts}
              onClick={() => setSheet("reposts")}
            />
            <AnalyticsCard
              Icon={Bookmark}
              label="Bookmarks"
              value={parentPost._count.bookmarks}
              onClick={() => setSheet("bookmarks")}
            />
          </section>
        )}
        {sheet && (
          <PostInteractorsSheet
            postId={parentPost.id}
            type={sheet}
            open={Boolean(sheet)}
            onOpenChange={(open) => !open && setSheet(null)}
          />
        )}
        <CreatePost parentId={parentPost.id} placeholderText="Post your reply" />
        <VirtualizedPostList
          items={replies}
          renderItem={renderReply}
          hasNextPage={hasNextPage}
          isFetchingNextPage={isFetchingNextPage}
          fetchNextPage={fetchNextPage}
          endText="No more replies"
          emptyText="No replies yet — be the first!"
        />
      </div>
    </>
  );
}

interface AnalyticsCardProps {
  Icon: React.ComponentType<React.SVGProps<SVGSVGElement> & { size?: number | string }>;
  label: string;
  value: number;
  onClick?: () => void;
}

const AnalyticsCard = ({ Icon, label, value, onClick }: AnalyticsCardProps) => {
  const baseClass =
    "rounded-2xl border border-white/10 p-3 text-left transition hover:border-white/25";
  const content = (
    <>
      <div className="flex items-center gap-2 text-xs uppercase tracking-wide text-gray-secondary">
        <Icon size={14} />
        {label}
      </div>
      <div className="mt-1 text-2xl font-semibold text-white">{value}</div>
    </>
  );
  if (onClick) {
    return (
      <button type="button" onClick={onClick} className={baseClass}>
        {content}
      </button>
    );
  }
  return <div className={baseClass}>{content}</div>;
};
