import { useEffect, useState, type ReactNode } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { ArrowLeft, BarChart3, Bookmark, Heart, Repeat2 } from "lucide-react";
import type { Post } from "@shared/types";
import useTitle from "../hooks/useTitle";
import useGoBack from "../hooks/useGoBack";
import useAuth from "../features/auth/context/useAuth";
import { usePostById, usePostReplies } from "../features/posts/hooks/usePosts";
import CreatePost from "../features/posts/components/CreatePost";
import PostCard from "../features/posts/components/PostCard";
import PostList from "../features/posts/components/PostList";
import { UnavailableQuote } from "../features/posts/components/QuoteCard";
import { postPath } from "../features/posts/lib/postPath";
import { useOnUserBlocked } from "../features/social/context/BlockDialogContext";
import { formatCount } from "../features/posts/lib/media";
import PostInteractorsSheet from "../components/PostInteractorsSheet";
import { PostSkeletonLoader } from "../components/LoadingSkeleton";
import { EmptyState } from "../components/ui/EmptyState";
import { ErrorState } from "../components/ui/ErrorState";
import { IconButton } from "../components/ui/IconButton";
import { buttonClasses } from "../components/ui/buttonClasses";
import { getErrorMessage, isApiError } from "../shared/api/ApiError";

const isNotFound = (error: unknown) => isApiError(error) && (error.status === 404 || error.code === "not_found");

const excerpt = (text: string | null, max = 50) => {
  if (!text) return "";
  const single = text.replace(/\s+/g, " ").trim();
  return single.length > max ? `${single.slice(0, max - 1)}…` : single;
};

/** The post this one replies to, shown above it (one level). */
const ParentContext = ({ parentId }: { parentId: string }) => {
  const query = usePostById(parentId);
  if (query.isPending) return <PostSkeletonLoader count={1} />;
  if (!query.data || isNotFound(query.error)) return <UnavailableQuote className="mx-4 mb-3" />;
  return <PostCard post={query.data} />;
};

/** A single post with its replies (`/:handle/status/:postId`). */
export default function PostView() {
  const { postId = "", handler = "" } = useParams<{ postId: string; handler: string }>();
  const navigate = useNavigate();
  const { user } = useAuth();
  const [sheet, setSheet] = useState<"likes" | "reposts" | null>(null);

  const postQuery = usePostById(postId);
  const notFound = isNotFound(postQuery.error);
  // A failed refresh keeps the post on screen, unless it is gone.
  const post = notFound ? undefined : postQuery.data;
  // In parallel with the post (not after it): a missing/hidden post 404s both the same way.
  const repliesQuery = usePostReplies(postId);

  useTitle(post ? `${post.author.username}: “${excerpt(post.content) || "Post"}”` : "Post");

  // Canonical URL: the handle in the address is cosmetic; fix it when it doesn't match the author.
  useEffect(() => {
    if (post && post.author.handler.toLowerCase() !== handler.toLowerCase()) {
      void navigate(postPath(post), { replace: true });
    }
  }, [handler, navigate, post]);

  const goBack = useGoBack();
  useOnUserBlocked(post?.authorId, goBack);

  let body: ReactNode;
  if (post) {
    // Keyed: the reply composer must not carry its text over to another post.
    body = (
      <FocalThread
        key={post.id}
        post={post}
        isAuthor={user?.id === post.authorId}
        onOpenSheet={setSheet}
        onDeleted={goBack}
      />
    );
  } else if (postQuery.isPending) {
    body = <PostSkeletonLoader count={2} />;
  } else {
    body = notFound ? (
      <EmptyState
        title="This post doesn't exist"
        description="It may have been deleted, or you can't see it."
        action={
          <Link to="/home" className={buttonClasses()}>
            Go to Home
          </Link>
        }
      />
    ) : (
      <ErrorState
        title="Couldn't load this post."
        description={getErrorMessage(postQuery.error, "Please try again.")}
        onRetry={() => void postQuery.refetch()}
        retrying={postQuery.isRefetching}
      />
    );
  }

  return (
    <div>
      <div className="sticky top-0 z-10 flex h-[53px] items-center gap-6 border-b border-border bg-header px-2 backdrop-blur-md">
        <IconButton label="Back" icon={<ArrowLeft size={20} />} onClick={goBack} />
        <h1 className="text-xl font-bold text-fg">Post</h1>
      </div>
      {body}
      {post && (
        <PostList
          query={repliesQuery}
          firstCommitRows={1}
          empty={<p className="px-4 py-10 text-center text-muted">No replies yet. Be the first to reply.</p>}
          errorTitle="Couldn't load replies."
        />
      )}
      {post && sheet && (
        <PostInteractorsSheet postId={post.id} type={sheet} open onOpenChange={(open) => !open && setSheet(null)} />
      )}
    </div>
  );
}

interface FocalThreadProps {
  post: Post;
  isAuthor: boolean;
  onOpenSheet: (sheet: "likes" | "reposts") => void;
  onDeleted: () => void;
}

const FocalThread = ({ post, isAuthor, onOpenSheet, onDeleted }: FocalThreadProps) => (
  <>
    {post.parentId && <ParentContext parentId={post.parentId} />}
    <PostCard post={post} variant="focal" onDeleted={onDeleted} />
    {isAuthor && (
      <section aria-label="Post activity" className="grid grid-cols-2 gap-2 border-b border-border p-4 sm:grid-cols-4">
        <Stat icon={<BarChart3 size={14} />} label="Views" value={post.viewCount} />
        <Stat icon={<Heart size={14} />} label="Likes" value={post._count.likes} onClick={() => onOpenSheet("likes")} />
        <Stat
          icon={<Repeat2 size={14} />}
          label="Reposts"
          value={post._count.reposts}
          onClick={() => onOpenSheet("reposts")}
        />
        <Stat icon={<Bookmark size={14} />} label="Bookmarks" value={post._count.bookmarks} />
      </section>
    )}
    <CreatePost replyTo={post} placeholderText="Write a reply…" />
  </>
);

interface StatProps {
  icon: ReactNode;
  label: string;
  value: number;
  onClick?: () => void;
}

const Stat = ({ icon, label, value, onClick }: StatProps) => {
  const content = (
    <>
      <span className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-muted">
        <span aria-hidden="true">{icon}</span>
        {label}
      </span>
      <span className="mt-1 block text-xl font-bold tabular-nums text-fg">{formatCount(value)}</span>
      {onClick && <span className="sr-only">, show who</span>}
    </>
  );
  const classes = "rounded-2xl border border-border px-3 py-2.5 text-left";
  return onClick ? (
    <button type="button" onClick={onClick} className={`${classes} transition-colors hover:bg-surface-hover`}>
      {content}
    </button>
  ) : (
    <div className={classes}>{content}</div>
  );
};
