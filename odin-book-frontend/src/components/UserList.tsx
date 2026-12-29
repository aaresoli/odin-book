import type { ReactNode } from "react";
import { Link } from "react-router-dom";
import type { UserListItem } from "@shared/types";
import ToggleFollowButton from "./ToggleFollowButton";
import UserAvatar from "../features/social/components/UserAvatar";
import { formatHandle } from "../utils/formatJoinDate";

interface UserListProps {
  users: UserListItem[];
  /** Plain text shown when the list is empty (ignored when `empty` is given). */
  emptyText?: string;
  /** Rich empty state (e.g. `<EmptyState …/>`). */
  empty?: ReactNode;
  showFollow?: boolean;
  /** Replaces the follow button (e.g. Unmute / Unblock in Settings). */
  renderAction?: (user: UserListItem) => ReactNode;
  /** Accessible name of the list. */
  label?: string;
}

/** Badge shown when the user follows the viewer. */
export const FollowsYouBadge = () => (
  <span className="shrink-0 rounded-sm bg-surface-raised px-1 py-px text-[11.5px] font-medium text-muted">
    Follows you
  </span>
);

/**
 * A list of people: the row is a link to the profile, the action (Follow by default) sits beside it
 * — never inside the link, so both stay separately focusable.
 */
const UserList = ({ users, emptyText, empty, showFollow = true, renderAction, label }: UserListProps) => {
  if (users.length === 0) {
    if (empty) return <>{empty}</>;
    if (emptyText) return <p className="px-4 py-10 text-center text-sm text-muted">{emptyText}</p>;
  }

  return (
    <ul aria-label={label}>
      {users.map((u) => (
        <li key={u.id} className="flex items-start gap-3 px-4 py-3 transition-colors hover:bg-surface">
          <Link to={`/${u.handler}`} className="group flex min-w-0 flex-1 items-start gap-3 rounded-lg">
            <UserAvatar user={u} size={40} />
            <span className="flex min-w-0 flex-col">
              <span className="truncate text-[15px] font-bold text-fg group-hover:underline">{u.username}</span>
              <span className="flex min-w-0 items-center gap-1.5">
                <span className="truncate text-[15px] text-muted">{formatHandle(u.handler)}</span>
                {u.relationship?.followedBy && <FollowsYouBadge />}
              </span>
              {u.about && <span className="mt-1 line-clamp-2 wrap-break-word text-[15px] text-fg">{u.about}</span>}
            </span>
          </Link>
          {renderAction
            ? renderAction(u)
            : showFollow && <ToggleFollowButton user={u} following={Boolean(u.relationship?.following)} />}
        </li>
      ))}
    </ul>
  );
};

export default UserList;
