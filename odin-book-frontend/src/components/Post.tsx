import { Fragment, memo, useMemo, useState } from "react";
import {
  Heart,
  Repeat2,
  Bookmark,
  MessageCircle,
  PenSquare,
  Flag,
  BarChart3,
} from "lucide-react";
import { Link, useNavigate } from "react-router-dom";
import AvatarIcon from "./Avatar";
import useInteractionMutation from "../hooks/useInteractionMutation";
import DeleteBtn from "./DeleteBtn";
import useAuth from "../features/auth/context/useAuth";
import useReportPostMutation from "../features/posts/hooks/useReportPostMutation";
import {
  formatHandle,
  formatPostTimestamp,
  formatTimeDifference,
} from "../utils/formatJoinDate";
import { MediaLightbox } from "./ui/MediaLightbox";
import type { MediaItem, Post as PostType, PublicUser } from "../shared/types";
import { useComposer } from "../features/posts/context/ComposerContext";

interface PostProps {
  post: PostType;
  isParentPost?: boolean;
  parentPostId?: string;
  handler?: string;
  profile?: PublicUser | null;
}

const Post = ({
  post,
  isParentPost = false,
  parentPostId,
  handler,
  profile,
}: PostProps) => {
  const { user } = useAuth();
  const navigate = useNavigate();
  const { open: openComposer } = useComposer();
  const interactionMutation = useInteractionMutation();
  const reportPostMutation = useReportPostMutation();
  const [lightbox, setLightbox] = useState<{ open: boolean; index: number }>({
    open: false,
    index: 0,
  });
  const [likeBurst, setLikeBurst] = useState(false);

  const richContent = useMemo(() => {
    if (!post.content) return null;
    return post.content.split(/(\s+)/).map((chunk, index) => {
      if (chunk.startsWith("#") && chunk.length > 1) {
        const tag = chunk.slice(1).replace(/[^\w]/g, "");
        if (!tag) return <Fragment key={`${chunk}-${index}`}>{chunk}</Fragment>;
        return (
          <Link
            key={`${chunk}-${index}`}
            to={`/tag/${encodeURIComponent(tag)}`}
            onClick={(event) => event.stopPropagation()}
            className="text-btn-blue hover:underline"
          >
            {chunk}
          </Link>
        );
      }

      if (chunk.startsWith("@") && chunk.length > 1) {
        const handle = chunk.slice(1).replace(/[^\w]/g, "");
        if (!handle) return <Fragment key={`${chunk}-${index}`}>{chunk}</Fragment>;
        return (
          <Link
            key={`${chunk}-${index}`}
            to={`/${handle}`}
            onClick={(event) => event.stopPropagation()}
            className="text-btn-blue hover:underline"
          >
            {chunk}
          </Link>
        );
      }

      return <Fragment key={`${chunk}-${index}`}>{chunk}</Fragment>;
    });
  }, [post.content]);

  if (!user) return null;

  const handleInteraction = (
    event: React.MouseEvent,
    interactionType: "likes" | "reposts" | "bookmarks",
  ) => {
    event.preventDefault();
    event.stopPropagation();
    interactionMutation.mutate({
      postId: post.id,
      interactionType,
      parentPostId,
      isParentPost,
      handler,
    });
    if (interactionType === "likes") {
      setLikeBurst(true);
      window.setTimeout(() => setLikeBurst(false), 360);
    }
  };

  const openLightbox = (event: React.MouseEvent, index: number) => {
    event.preventDefault();
    event.stopPropagation();
    setLightbox({ open: true, index });
  };

  const likes = post.likes ?? [];
  const reposts = post.reposts ?? [];
  const bookmarks = post.bookmarks ?? [];
  const counts = post._count ?? {
    likes: 0,
    replies: 0,
    reposts: 0,
    bookmarks: 0,
  };

  const isLikedByUser = likes.some((l) => l.userId === user.id);
  const isRepostedByUser = reposts.some((r) => r.userId === user.id);
  const isBookmarkedByUser = bookmarks.some((b) => b.userId === user.id);
  const isRepostedByProfileUser = profile
    ? reposts.some((r) => r.userId === profile.id)
    : false;

  const postLink = `/${post.author.handler}/status/${post.id}`;

  const renderMediaCard = (
    mediaItem: MediaItem,
    index: number,
    isCompact = false,
  ) => {
    const sharedClassName = isCompact
      ? "aspect-square w-full rounded-2xl object-cover"
      : "max-h-[60vh] w-full rounded-2xl object-cover";

    if (mediaItem.type === "VIDEO") {
      return (
        <video
          key={mediaItem.id || mediaItem.url}
          src={mediaItem.url}
          className={sharedClassName}
          controls
          onClick={(event) => event.stopPropagation()}
        />
      );
    }

    return (
      <button
        type="button"
        key={mediaItem.id || mediaItem.url}
        onClick={(event) => openLightbox(event, index)}
        className="block"
      >
        <img
          src={mediaItem.url}
          alt={`Post media ${index + 1}`}
          loading="lazy"
          decoding="async"
          className={sharedClassName}
        />
      </button>
    );
  };

  const renderQuotedPost = () => {
    if (!post.quotedPost) return null;
    return (
      <Link
        to={`/${post.quotedPost.author.handler}/status/${post.quotedPost.id}`}
        onClick={(event) => event.stopPropagation()}
        className="mt-3 block rounded-2xl border border-white/15 p-3 hover:bg-post-hover"
      >
        <div className="mb-2 flex items-center gap-2 text-sm">
          <span className="font-semibold text-white">
            {post.quotedPost.author.username}
          </span>
          <span className="text-gray-secondary">
            {formatHandle(post.quotedPost.author.handler)}
          </span>
        </div>
        {post.quotedPost.content && (
          <p className="break-words text-[15px] text-second-gray">
            {post.quotedPost.content}
          </p>
        )}
        {post.quotedPost.media.length > 0 && (
          <div
            className={`mt-3 grid gap-2 ${
              post.quotedPost.media.length > 1 ? "grid-cols-2" : "grid-cols-1"
            }`}
          >
            {post.quotedPost.media.map((mediaItem, index) =>
              renderMediaCard(
                mediaItem,
                index,
                (post.quotedPost?.media.length ?? 0) > 1,
              ),
            )}
          </div>
        )}
      </Link>
    );
  };

  const renderPostContent = () => (
    <>
      <MediaLightbox
        key={`${lightbox.open}-${lightbox.index}`}
        open={lightbox.open}
        onOpenChange={(open) => setLightbox((current) => ({ ...current, open }))}
        media={post.media}
        initialIndex={lightbox.index}
      />
      {post.content && (
        <p className="break-words text-[15.5px] leading-snug text-second-gray">
          {richContent}
        </p>
      )}
      {post.media.length > 0 && (
        <div
          className={`mt-3 grid gap-2 ${
            post.media.length > 1 ? "grid-cols-2" : "grid-cols-1"
          }`}
        >
          {post.media.map((mediaItem, index) =>
            renderMediaCard(mediaItem, index, post.media.length > 1),
          )}
        </div>
      )}
      {renderQuotedPost()}
    </>
  );

  const renderInteractionButtons = () => (
    <div className="mt-2 flex items-center justify-between text-gray-secondary">
      <button
        type="button"
        aria-label={`Reply, ${counts.replies} replies`}
        className="group flex items-center gap-1 rounded-full p-2 transition hover:bg-blue-hover hover:text-btn-blue"
        onClick={(event) => {
          event.preventDefault();
          event.stopPropagation();
          navigate(postLink);
        }}
      >
        <MessageCircle size={18} />
        <span className="text-sm">{counts.replies}</span>
      </button>

      <button
        type="button"
        aria-label={`Repost, ${counts.reposts} reposts`}
        aria-pressed={isRepostedByUser}
        className={`group flex items-center gap-1 rounded-full p-2 transition hover:bg-repost-hover hover:text-repost-green ${
          isRepostedByUser ? "text-repost-green" : ""
        }`}
        onClick={(e) => handleInteraction(e, "reposts")}
      >
        <Repeat2 size={19} />
        <span className="text-sm">{counts.reposts}</span>
      </button>

      <button
        type="button"
        aria-label={`Like, ${counts.likes} likes`}
        aria-pressed={isLikedByUser}
        className={`group flex items-center gap-1 rounded-full p-2 transition hover:bg-red-like-hover hover:text-red-like ${
          isLikedByUser ? "text-red-like" : ""
        }`}
        onClick={(e) => handleInteraction(e, "likes")}
      >
        <Heart
          size={17}
          className={likeBurst ? "animate-like-burst" : ""}
          fill={isLikedByUser ? "currentColor" : "none"}
        />
        <span className="text-sm">{counts.likes}</span>
      </button>

      <button
        type="button"
        aria-label={`Bookmark, ${counts.bookmarks} bookmarks`}
        aria-pressed={isBookmarkedByUser}
        className={`group flex items-center gap-1 rounded-full p-2 transition hover:bg-blue-hover hover:text-blue-bookmark ${
          isBookmarkedByUser ? "text-blue-bookmark" : ""
        }`}
        onClick={(e) => handleInteraction(e, "bookmarks")}
      >
        <Bookmark
          size={18}
          fill={isBookmarkedByUser ? "currentColor" : "none"}
        />
        <span className="text-sm">{counts.bookmarks}</span>
      </button>

      <button
        type="button"
        aria-label="Quote post"
        className="rounded-full p-2 transition hover:bg-blue-hover hover:text-blue-bookmark"
        onClick={(event) => {
          event.preventDefault();
          event.stopPropagation();
          openComposer({ quotedPost: post });
        }}
      >
        <PenSquare size={17} />
      </button>

      {post.author.id !== user.id && (
        <button
          type="button"
          aria-label="Report post"
          className="rounded-full p-2 transition hover:bg-red-like-hover hover:text-red-like"
          onClick={(event) => {
            event.preventDefault();
            event.stopPropagation();
            reportPostMutation.mutate({
              postId: post.id,
              reason: "Reported from post card",
            });
          }}
        >
          <Flag size={17} />
        </button>
      )}
    </div>
  );

  const repostHeader = (isRepostedByUser || isRepostedByProfileUser) && (
    <div className="flex items-center gap-1 px-4 pt-2 text-[13px] text-gray-secondary">
      <Repeat2 color="currentColor" size={15} />
      <span>
        {isRepostedByProfileUser && profile
          ? `${profile.username} reposted`
          : "You reposted"}
      </span>
    </div>
  );

  if (isParentPost) {
    return (
      <article className="flex flex-col border-b border-white/10 p-4">
        {repostHeader}
        <div className="mb-4 flex items-center gap-2">
          <Link
            to={`/${post.author.handler}`}
            aria-label={`${post.author.username} profile`}
          >
            {post.author.avatar ? (
              <img
                src={post.author.avatar}
                alt={`${post.author.username}'s avatar`}
                loading="lazy"
                decoding="async"
                className="h-11 w-11 rounded-full object-cover"
              />
            ) : (
              <AvatarIcon size={44} />
            )}
          </Link>
          <Link to={`/${post.author.handler}`} className="flex flex-col">
            <span className="font-bold leading-tight hover:underline">
              {post.author.username}
            </span>
            <span className="text-sm leading-tight text-gray-secondary">
              {formatHandle(post.author.handler)}
            </span>
          </Link>
          {post.author.id === user.id && (
            <DeleteBtn
              postId={post.id}
              userId={user.id}
              content={post.content}
              parentPostId={parentPostId}
              isParentPost={isParentPost}
            />
          )}
        </div>

        {renderPostContent()}
        <section className="mt-3 border-b border-white/10 pb-3 text-sm text-gray-secondary">
          <span>{formatPostTimestamp(post.createdAt)}</span>
          {post.viewCount !== undefined && (
            <span className="ml-2 inline-flex items-center gap-1">
              <BarChart3 size={14} />
              {post.viewCount} views
            </span>
          )}
        </section>

        {renderInteractionButtons()}
      </article>
    );
  }

  return (
    <article
      onClick={() => navigate(postLink)}
      onKeyDown={(event) => {
        if (event.target === event.currentTarget && event.key === "Enter") {
          navigate(postLink);
        }
      }}
      role="link"
      tabIndex={0}
      aria-label={`Post by ${post.author.username}`}
      className="cursor-pointer border-b border-white/10 hover:bg-post-hover focus-visible:bg-post-hover"
    >
      {repostHeader}
      <div className="flex gap-3 p-4 pb-2">
        <div className="shrink-0">
          <Link
            to={`/${post.author.handler}`}
            onClick={(event) => event.stopPropagation()}
          >
            {post.author.avatar ? (
              <img
                src={post.author.avatar}
                alt={`${post.author.username}'s avatar`}
                loading="lazy"
                decoding="async"
                className="h-11 w-11 rounded-full object-cover"
              />
            ) : (
              <AvatarIcon size={44} />
            )}
          </Link>
        </div>
        <div className="flex min-w-0 flex-1 flex-col">
          <div className="flex items-center gap-1 text-[15px]">
            <Link
              to={`/${post.author.handler}`}
              className="flex items-center"
              onClick={(event) => event.stopPropagation()}
            >
              <span className="truncate font-semibold hover:underline">
                {post.author.username}
              </span>
              <span className="ml-1 truncate text-gray-secondary">
                {formatHandle(post.author.handler)}
              </span>
              <span className="ml-1 truncate text-gray-secondary">
                · {formatTimeDifference(post.createdAt)}
              </span>
            </Link>
            {post.author.id === user.id && (
              <DeleteBtn
                postId={post.id}
                userId={user.id}
                content={post.content}
                parentPostId={parentPostId}
                handler={handler}
              />
            )}
          </div>
          {renderPostContent()}
          {renderInteractionButtons()}
        </div>
      </div>
    </article>
  );
};

export default memo(Post);
