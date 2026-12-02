import { forwardRef, memo, useState, type ReactNode } from "react";
import * as DropdownMenu from "@radix-ui/react-dropdown-menu";
import { Bookmark, Heart, MessageCircle, Quote, Repeat2, Share } from "lucide-react";
import type { Post } from "@shared/types";
import { cn } from "../../../shared/lib/cn";
import { useComposerActions } from "../context/ComposerContext";
import { usePostInteraction } from "../hooks/usePostMutations";
import { formatCount, pluralize } from "../lib/media";
import { menuContentClass, menuItemClass } from "./PostMenu";
import { copyPostLink } from "./shareLink";

type Tone = "accent" | "like" | "repost";

const toneClasses: Record<Tone, { hover: string; active: string; halo: string }> = {
  accent: { hover: "hover:text-accent", active: "text-accent", halo: "group-hover:bg-accent-soft" },
  like: { hover: "hover:text-like", active: "text-like", halo: "group-hover:bg-like-soft" },
  repost: { hover: "hover:text-repost", active: "text-repost", halo: "group-hover:bg-repost-soft" },
};

interface ActionButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  label: string;
  icon: ReactNode;
  count?: number;
  tone: Tone;
  active?: boolean;
}

/** Icon + count; the accessible name carries the count ("Like, 3 likes"). 36px hit area. */
const ActionButton = forwardRef<HTMLButtonElement, ActionButtonProps>(
  ({ label, icon, count, tone, active = false, className, ...rest }, ref) => {
    const classes = toneClasses[tone];
    return (
      <button
        ref={ref}
        type="button"
        aria-label={label}
        title={label.split(",")[0]}
        className={cn(
          "group -ml-2 flex h-9 min-w-[36px] items-center gap-0.5 rounded-full pr-2 text-[13px] text-muted transition-colors",
          classes.hover,
          active && classes.active,
          className,
        )}
        {...rest}
      >
        <span
          aria-hidden="true"
          className={cn("grid h-9 w-9 place-items-center rounded-full transition-colors", classes.halo)}
        >
          {icon}
        </span>
        {count !== undefined && (
          <span aria-hidden="true" className="min-w-[1ch] tabular-nums">
            {count > 0 ? formatCount(count) : ""}
          </span>
        )}
      </button>
    );
  },
);
ActionButton.displayName = "ActionButton";

interface PostActionsProps {
  post: Post;
  /** Larger icons on the focal post. */
  size?: "md" | "lg";
}

/**
 * Reply · Repost/Quote · Like · Bookmark · Share. Plain buttons, so Enter/Space act on the button
 * itself (UX-02). Reply opens the composer in reply mode (UX-31); Repost opens a small menu with
 * Repost/Undo and Quote.
 */
const PostActions = ({ post, size = "md" }: PostActionsProps) => {
  const { open: openComposer } = useComposerActions();
  const { toggle } = usePostInteraction();
  const [burst, setBurst] = useState(false);
  const iconSize = size === "lg" ? 22 : 18;
  const { liked, reposted, bookmarked } = post.viewer;
  const counts = post._count;

  return (
    <div className={cn("flex items-center justify-between", size === "lg" ? "py-1" : "mt-1 max-w-[425px]")}>
      <ActionButton
        label={`Reply, ${pluralize(counts.replies, "reply", "replies")}`}
        icon={<MessageCircle size={iconSize} />}
        count={counts.replies}
        tone="accent"
        onClick={() => openComposer({ replyTo: post })}
      />

      <DropdownMenu.Root modal={false}>
        <DropdownMenu.Trigger asChild>
          <ActionButton
            label={`${reposted ? "Reposted" : "Repost"}, ${pluralize(counts.reposts, "repost")}`}
            icon={<Repeat2 size={iconSize + 1} />}
            count={counts.reposts}
            tone="repost"
            active={reposted}
          />
        </DropdownMenu.Trigger>
        <DropdownMenu.Portal>
          <DropdownMenu.Content align="start" sideOffset={4} className={menuContentClass} loop>
            <DropdownMenu.Item className={menuItemClass} onSelect={() => toggle(post, "repost")}>
              <Repeat2 size={18} aria-hidden="true" />
              {reposted ? "Undo repost" : "Repost"}
            </DropdownMenu.Item>
            <DropdownMenu.Item className={menuItemClass} onSelect={() => openComposer({ quotedPost: post })}>
              <Quote size={18} aria-hidden="true" />
              Quote
            </DropdownMenu.Item>
          </DropdownMenu.Content>
        </DropdownMenu.Portal>
      </DropdownMenu.Root>

      <ActionButton
        label={`Like, ${pluralize(counts.likes, "like")}`}
        aria-pressed={liked}
        icon={
          <Heart
            size={iconSize}
            fill={liked ? "currentColor" : "none"}
            className={burst ? "animate-like-burst" : undefined}
            onAnimationEnd={() => setBurst(false)}
          />
        }
        count={counts.likes}
        tone="like"
        active={liked}
        onClick={() => {
          if (!liked) setBurst(true);
          toggle(post, "like");
        }}
      />

      <ActionButton
        label={`Bookmark, ${pluralize(counts.bookmarks, "bookmark")}`}
        aria-pressed={bookmarked}
        icon={<Bookmark size={iconSize} fill={bookmarked ? "currentColor" : "none"} />}
        count={counts.bookmarks}
        tone="accent"
        active={bookmarked}
        onClick={() => toggle(post, "bookmark")}
      />

      <ActionButton
        label="Copy link to post"
        icon={<Share size={iconSize - 1} />}
        tone="accent"
        onClick={() => void copyPostLink(post)}
      />
    </div>
  );
};

export default memo(PostActions);
