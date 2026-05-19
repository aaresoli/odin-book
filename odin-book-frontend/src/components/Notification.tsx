import { memo } from "react";
import { AtSign, Heart, MessageCircle, Repeat2, UserPlus } from "lucide-react";
import { Link } from "react-router-dom";
import type { NotificationItem, NotificationType } from "../shared/types";
import { formatHandle } from "../utils/formatJoinDate";
import AvatarIcon from "./Avatar";

interface NotificationProps {
  n: NotificationItem;
}

const renderIcon = (type: NotificationType) => {
  switch (type) {
    case "LIKE":
      return <Heart stroke="#F91880" fill="#F91880" size={26} aria-label="Like" />;
    case "REPOST":
      return <Repeat2 stroke="#00BA7C" size={28} aria-label="Repost" />;
    case "FOLLOW":
      return <UserPlus stroke="#1A8BD6" fill="#1A8BD6" size={28} aria-label="Follow" />;
    case "REPLY":
      return <MessageCircle stroke="#1A8BD6" size={26} aria-label="Reply" />;
    case "MENTION":
      return <AtSign stroke="#1A8BD6" size={26} aria-label="Mention" />;
    default:
      return null;
  }
};

const endpoint = (notification: NotificationItem): string => {
  const handle = notification.actor?.handler ?? "";
  if (notification.type === "FOLLOW" || !notification.postId) {
    return `/${handle}`;
  }
  return `/${handle}/status/${notification.postId}`;
};

function Notification({ n }: NotificationProps) {
  const user = n.actor;
  if (!user) return null;

  return (
    <Link
      to={endpoint(n)}
      className={`block focus:outline-none focus:ring-2 focus:ring-btn-blue ${
        n.isRead ? "" : "bg-btn-blue/[0.06]"
      }`}
    >
      <article className="flex flex-col gap-2 border-b border-white/20 py-3 hover:bg-post-hover">
        <div className="flex items-center gap-2 pl-7">
          {renderIcon(n.type)}
          {user.avatar ? (
            <img
              src={user.avatar}
              alt={`${user.username}'s avatar`}
              loading="lazy"
              decoding="async"
              className="h-10 w-10 rounded-full object-cover"
            />
          ) : (
            <AvatarIcon size={40} />
          )}
          <span className="ml-1 text-sm font-semibold text-white">{user.username}</span>
          <span className="ml-1 text-sm text-gray-secondary">{formatHandle(user.handler)}</span>
        </div>
        <div className="pl-16 text-[15px] text-second-gray">{n.content}</div>
        {n.post?.content && (
          <div className="break-words pl-16 pr-16 text-sm text-gray-secondary">
            {n.post.content}
          </div>
        )}
      </article>
    </Link>
  );
}

export default memo(Notification);
