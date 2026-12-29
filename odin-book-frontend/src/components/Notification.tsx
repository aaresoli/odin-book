import { memo, type ReactNode } from "react";
import { AtSign, Heart, MessageCircle, Quote, Repeat2, UserPlus } from "lucide-react";
import { Link } from "react-router-dom";
import type { Notification as NotificationItem, NotificationType } from "@shared/types";
import UserAvatar from "../features/social/components/UserAvatar";
import { Time } from "./ui/Time";
import { cn } from "../shared/lib/cn";

interface NotificationProps {
  n: NotificationItem;
  /** Highlight as new (unread when the page opened). */
  highlight?: boolean;
}

const ICONS: Record<NotificationType, ReactNode> = {
  LIKE: <Heart className="text-like" fill="currentColor" size={26} />,
  REPOST: <Repeat2 className="text-repost" size={28} />,
  FOLLOW: <UserPlus className="text-accent-ink" size={26} />,
  REPLY: <MessageCircle className="text-accent-ink" size={26} />,
  MENTION: <AtSign className="text-accent-ink" size={26} />,
  QUOTE: <Quote className="text-accent-ink" size={24} />,
};

/** Notification text from `type` + `actor` (D16) — the stored `content` isn't authoritative. */
const notificationAction = (type: NotificationType): string => {
  switch (type) {
    case "LIKE":
      return "liked your post";
    case "REPOST":
      return "reposted your post";
    case "FOLLOW":
      return "followed you";
    case "REPLY":
      return "replied to your post";
    case "MENTION":
      return "mentioned you";
    case "QUOTE":
      return "quoted your post";
    default:
      return "interacted with you";
  }
};

/** Where a notification leads: the post (by its real author, FE-29) or the actor's profile. */
const notificationHref = (n: NotificationItem): string => {
  if (n.type !== "FOLLOW" && n.post) return `/${n.post.authorHandler}/status/${n.post.id}`;
  return n.actor ? `/${n.actor.handler}` : "/notifications";
};

/** Posts written by the actor (their reply/mention/quote) read as content; yours are muted context. */
const actorWrotePost = (type: NotificationType) => type === "REPLY" || type === "MENTION" || type === "QUOTE";

function Notification({ n, highlight = false }: NotificationProps) {
  const actor = n.actor;
  const name = actor?.username ?? "Someone";
  const snippet = n.type !== "FOLLOW" ? n.post?.content?.trim() : undefined;

  return (
    <Link
      to={notificationHref(n)}
      className={cn(
        "flex gap-3 border-b border-border px-4 py-3 transition-colors hover:bg-surface",
        highlight && "bg-accent/6 hover:bg-accent/10",
      )}
    >
      <span aria-hidden="true" className="flex w-10 shrink-0 justify-end pt-1">
        {ICONS[n.type]}
      </span>
      <span className="flex min-w-0 flex-1 flex-col gap-2">
        {actor && <UserAvatar user={actor} size={32} />}
        <span className="text-[15px] leading-5 text-fg">
          {highlight && <span className="sr-only">New: </span>}
          <span className="font-bold">{name}</span> {notificationAction(n.type)}
          <span className="text-muted">
            {" "}
            · <Time value={n.createdAt} />
          </span>
        </span>
        {snippet && (
          <span
            className={cn(
              "line-clamp-3 wrap-break-word text-[15px] leading-5",
              actorWrotePost(n.type) ? "text-fg" : "text-muted",
            )}
          >
            {snippet}
          </span>
        )}
      </span>
    </Link>
  );
}

export default memo(Notification);
