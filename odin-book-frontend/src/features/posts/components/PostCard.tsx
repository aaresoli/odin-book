import { memo, useCallback, useId, type MouseEvent } from "react";
import { Link, useNavigate } from "react-router-dom";
import { BarChart3, Repeat2 } from "lucide-react";
import type { FeedItem, Post } from "@shared/types";
import { Time } from "../../../components/ui/Time";
import { formatAbsolute } from "../../../components/ui/timeFormat";
import useAuth from "../../auth/context/useAuth";
import { formatCount } from "../lib/media";
import PostActions from "./PostActions";
import PostMedia from "./PostMedia";
import PostMenu from "./PostMenu";
import { postPath } from "../lib/postPath";
import QuoteCard, { UnavailableQuote } from "./QuoteCard";
import RichText from "./RichText";
import UserAvatar from "./UserAvatar";

export interface PostCardProps {
  post: Post | FeedItem;
  /** `focal`: the main post of a thread page (bigger text, full timestamp, counts row). */
  variant?: "feed" | "focal";
  /** Focal post only: called after it was deleted (e.g. leave the page). */
  onDeleted?: () => void;
}

/** Elements whose clicks belong to themselves, not to the card. */
const INTERACTIVE = "a, button, input, textarea, select, label, video, summary, [role='menuitem'], [role='dialog']";

const repostedByOf = (post: Post | FeedItem) => ("repostedBy" in post ? post.repostedBy : null);

/**
 * A post (UX-02): a plain `<article>` (no `role=link`), labelled by its author. Keyboard and
 * screen-reader users open the post through the timestamp link; mouse users can click anywhere
 * that isn't a control. Clicks coming from portals (menus, dialogs, the lightbox) are ignored
 * because they aren't DOM descendants (FE-06).
 */
const PostCard = ({ post, variant = "feed", onDeleted }: PostCardProps) => {
  const { user } = useAuth();
  const navigate = useNavigate();
  const nameId = useId();
  const link = postPath(post);
  const isOwn = user?.id === post.authorId;
  const repostedBy = repostedByOf(post);
  const focal = variant === "focal";

  const onCardClick = useCallback(
    (event: MouseEvent<HTMLElement>) => {
      if (event.defaultPrevented || event.button !== 0) return;
      const target = event.target as Element;
      if (!event.currentTarget.contains(target)) return;
      if (target.closest(INTERACTIVE)) return;
      if (window.getSelection()?.toString()) return;
      if (event.metaKey || event.ctrlKey) {
        window.open(link, "_blank", "noopener");
        return;
      }
      void navigate(link);
    },
    [link, navigate],
  );

  const authorLink = `/${post.author.handler}`;
  const quote = post.quotedPost ? (
    <QuoteCard post={post.quotedPost} />
  ) : post.quoteUnavailable ? (
    <UnavailableQuote />
  ) : null;

  const edited = post.editedAt ? (
    <span className="shrink-0 text-muted" title={`Edited ${formatAbsolute(new Date(post.editedAt))}`}>
      Edited
    </span>
  ) : null;

  const repostLine = repostedBy && (
    <div className="mb-0.5 flex items-center gap-3 text-[13px] font-semibold text-muted">
      <span className="flex w-10 justify-end">
        <Repeat2 size={14} aria-hidden="true" />
      </span>
      <Link to={`/${repostedBy.handler}`} className="min-w-0 truncate hover:underline">
        {repostedBy.id === user?.id ? "You reposted" : `${repostedBy.username} reposted`}
      </Link>
    </div>
  );

  if (focal) {
    return (
      <article aria-labelledby={nameId} className="border-b border-border px-4 pt-3">
        {repostLine}
        <div className="flex items-center gap-3">
          <Link to={authorLink} tabIndex={-1} aria-hidden="true" className="shrink-0">
            <UserAvatar user={post.author} size={40} />
          </Link>
          <Link to={authorLink} className="flex min-w-0 flex-1 flex-col leading-tight">
            <span id={nameId} className="truncate font-bold text-fg hover:underline">
              {post.author.username}
            </span>
            <span className="truncate text-[15px] text-muted">@{post.author.handler}</span>
          </Link>
          <PostMenu post={post} isOwn={isOwn} onDeleted={onDeleted} />
        </div>

        {post.content && <RichText text={post.content} className="mt-3 text-[17px] leading-normal text-fg" />}
        <PostMedia media={post.media} />
        {quote}

        <div className="mt-4 flex flex-wrap items-center gap-x-1 border-b border-border pb-4 text-[15px] text-muted">
          <Link to={link} className="hover:underline">
            <Time value={post.createdAt} format="absolute" />
          </Link>
          {edited && (
            <>
              <span aria-hidden="true">·</span>
              {edited}
            </>
          )}
          <span aria-hidden="true">·</span>
          <span className="inline-flex items-center gap-1">
            <BarChart3 size={15} aria-hidden="true" />
            <span>
              <span className="font-bold text-fg">{formatCount(post.viewCount)}</span>{" "}
              {post.viewCount === 1 ? "View" : "Views"}
            </span>
          </span>
        </div>

        <div className="border-b border-border py-1">
          <PostActions post={post} size="lg" />
        </div>
      </article>
    );
  }

  return (
    // Pointer convenience only (UX-02): keyboard/AT users open the post via the timestamp link.
    // eslint-disable-next-line jsx-a11y/click-events-have-key-events, jsx-a11y/no-noninteractive-element-interactions
    <article
      aria-labelledby={nameId}
      onClick={onCardClick}
      className="cursor-pointer border-b border-border px-4 pb-1 pt-3 transition-colors hover:bg-white/[0.03]"
    >
      {repostLine}
      <div className="flex gap-3">
        <Link to={authorLink} tabIndex={-1} aria-hidden="true" className="shrink-0 self-start">
          <UserAvatar user={post.author} size={40} />
        </Link>
        <div className="min-w-0 flex-1">
          <div className="flex min-w-0 items-center gap-1 text-[15px] leading-5">
            <Link to={authorLink} className="flex min-w-0 items-baseline gap-1">
              <span id={nameId} className="min-w-0 truncate font-bold text-fg hover:underline">
                {post.author.username}
              </span>
              <span className="min-w-0 truncate text-muted">@{post.author.handler}</span>
            </Link>
            <span aria-hidden="true" className="shrink-0 text-muted">
              ·
            </span>
            <Link to={link} className="shrink-0 text-muted hover:underline">
              <Time value={post.createdAt} />
            </Link>
            {edited && (
              <>
                <span aria-hidden="true" className="shrink-0 text-muted">
                  ·
                </span>
                {edited}
              </>
            )}
            <div className="-my-1.5 ml-auto shrink-0 pl-1">
              <PostMenu post={post} isOwn={isOwn} />
            </div>
          </div>
          {post.content && <RichText text={post.content} className="mt-0.5 text-[15px] leading-5 text-fg" />}
          <PostMedia media={post.media} />
          {quote}
          <PostActions post={post} />
        </div>
      </div>
    </article>
  );
};

export default memo(PostCard);

