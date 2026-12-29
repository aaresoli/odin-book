import { memo } from "react";
import { Link, useNavigate } from "react-router-dom";
import type { Post } from "@shared/types";
import { Time } from "../../../components/ui/Time";
import { cn } from "../../../shared/lib/cn";
import { postPath } from "../lib/postPath";
import PostMedia from "./PostMedia";
import UserAvatar from "./UserAvatar";

/** Shown where a quoted post was deleted or is hidden from the viewer (D3). */
export const UnavailableQuote = ({ className }: { className?: string }) => (
  <div className={cn("mt-3 rounded-2xl border border-border bg-surface px-4 py-3 text-[15px] text-muted", className)}>
    This post is unavailable.
  </div>
);

interface QuoteCardProps {
  post: Post;
  /** Inside the composer: no navigation at all. */
  static?: boolean;
}

/**
 * The quoted post inside another post. It's a `div` (not a link wrapping other controls): mouse
 * users can click anywhere; keyboard and screen-reader users get a real link on the timestamp.
 * Media are non-interactive thumbnails (FE-14). `preventDefault` stops the outer card's click.
 */
const QuoteCard = ({ post, static: isStatic = false }: QuoteCardProps) => {
  const navigate = useNavigate();
  const link = postPath(post);

  return (
    // Pointer convenience only: keyboard/AT users get the real link on the timestamp.
    // eslint-disable-next-line jsx-a11y/click-events-have-key-events
    <div
      className={cn(
        "mt-3 overflow-hidden rounded-2xl border border-border",
        !isStatic && "cursor-pointer transition-colors hover:bg-white/3",
      )}
      onClick={
        isStatic
          ? undefined
          : (event) => {
              event.preventDefault();
              if ((event.target as Element).closest("a")) return;
              if (window.getSelection()?.toString()) return;
              void navigate(link);
            }
      }
    >
      <div className={cn("px-3 pt-3", !post.content && !post.media.length && "pb-3")}>
        <div className="flex min-w-0 items-center gap-1 text-[15px]">
          <UserAvatar user={post.author} size={20} />
          <span className="min-w-0 truncate font-bold text-fg">{post.author.username}</span>
          <span className="min-w-0 truncate text-muted">@{post.author.handler}</span>
          <span aria-hidden="true" className="text-muted">
            ·
          </span>
          {isStatic ? (
            <Time value={post.createdAt} className="shrink-0 text-muted" />
          ) : (
            <Link to={link} className="shrink-0 text-muted hover:underline">
              <Time value={post.createdAt} />
            </Link>
          )}
        </div>
        {post.content && (
          <p className="mt-1 line-clamp-4 whitespace-pre-wrap wrap-break-word pb-3 text-[15px] text-fg">
            {post.content}
          </p>
        )}
      </div>
      {post.media.length > 0 && (
        <div className={cn(!post.content && "pt-2", "[&>div]:mt-0 [&>div]:rounded-none [&>div]:border-0")}>
          <PostMedia media={post.media} interactive={false} compact />
        </div>
      )}
    </div>
  );
};

export default memo(QuoteCard);
