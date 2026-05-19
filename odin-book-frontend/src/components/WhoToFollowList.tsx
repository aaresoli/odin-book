import { Link } from "react-router-dom";
import Spinner from "./Spinner";
import ToggleFollowButton from "./ToggleFollowButton";
import AvatarIcon from "./Avatar";
import { formatHandle } from "../utils/formatJoinDate";
import type { PublicUser } from "../shared/types";

interface WhoToFollowListProps {
  data?: PublicUser[];
  isLoading?: boolean;
}

const WhoToFollowList = ({ data, isLoading }: WhoToFollowListProps) => {
  const users = !isLoading && data ? data.slice(0, 8) : [];

  return (
    <div className="mx-4 mt-5 overflow-hidden rounded-2xl border border-white/10 bg-black">
      <h2 className="p-4 text-xl font-bold text-white">You might like</h2>
      <ul className="mb-3">
        {(isLoading || !data) && (
          <div className="flex justify-center py-6">
            <Spinner />
          </div>
        )}
        {users.map((u) => (
          <li
            key={u.id}
            className="flex items-center justify-between gap-3 px-4 py-3 transition-colors hover:bg-white/5"
          >
            <Link
              to={`/${u.handler}`}
              className="flex min-w-0 items-center gap-3"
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
              </div>
            </Link>
            <ToggleFollowButton
              isFollowing={(u.followers?.length ?? 0) > 0}
              user={u}
            />
          </li>
        ))}
      </ul>
    </div>
  );
};

export default WhoToFollowList;
