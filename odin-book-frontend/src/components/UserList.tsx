import { Link } from "react-router-dom";
import AvatarIcon from "./Avatar";
import ToggleFollowButton from "./ToggleFollowButton";
import { formatHandle } from "../utils/formatJoinDate";
import type { PublicUser } from "../shared/types";

interface UserListProps {
  users: PublicUser[];
  emptyText?: string;
  showFollow?: boolean;
}

const UserList = ({ users, emptyText, showFollow = true }: UserListProps) => {
  if (users.length === 0 && emptyText) {
    return (
      <div className="px-4 py-10 text-center text-sm text-gray-secondary">
        {emptyText}
      </div>
    );
  }

  return (
    <ul>
      {users.map((u) => (
        <li
          key={u.id}
          className="flex items-center justify-between gap-3 px-4 py-3 transition-colors hover:bg-white/5"
        >
          <Link
            to={`/${u.handler}`}
            className="flex min-w-0 flex-1 items-center gap-3"
          >
            <div className="shrink-0">
              {u.avatar ? (
                <img
                  src={u.avatar}
                  alt={u.username}
                  loading="lazy"
                  decoding="async"
                  className="h-10 w-10 rounded-full object-cover"
                />
              ) : (
                <AvatarIcon size={40} />
              )}
            </div>
            <div className="flex min-w-0 flex-col">
              <span className="truncate text-sm font-bold text-white hover:underline">
                {u.username}
              </span>
              <span className="truncate text-sm text-gray-secondary">
                {formatHandle(u.handler)}
              </span>
              {u.about && (
                <span className="truncate text-sm text-gray-secondary">
                  {u.about}
                </span>
              )}
            </div>
          </Link>
          {showFollow && (
            <ToggleFollowButton
              isFollowing={(u.followers?.length ?? 0) > 0}
              user={u}
            />
          )}
        </li>
      ))}
    </ul>
  );
};

export default UserList;
