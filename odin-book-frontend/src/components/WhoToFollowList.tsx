import { Link } from "react-router-dom";
import Spinner from "./Spinner";
import ToggleFollowButton from "./ToggleFollowButton";
import AvatarIcon from "./Avatar";
import { formatHandle } from "../utils/formatJoinDate";
import type { PublicUser } from "../shared/types";

interface WhoToFollowListProps {
  data?: PublicUser[];
  isLoading?: boolean;
  error?: string;
  onRetry?: () => void;
}

const WhoToFollowList = ({ data, isLoading, error, onRetry }: WhoToFollowListProps) => {
  const users = !isLoading && data ? data.slice(0, 8) : [];

  return (
    <div className="mx-4 mt-5 overflow-hidden rounded-2xl border border-white/10 bg-black">
      <h2 className="p-4 text-xl font-bold text-white">You might like</h2>
      {isLoading && <div className="flex justify-center py-6"><Spinner /></div>}
      {error && (
        <div className="px-4 pb-4 text-sm text-gray-secondary">
          <p>Could not load suggestions.</p>
          {onRetry && <button type="button" onClick={onRetry} className="mt-2 font-semibold text-btn-blue hover:underline">Try again</button>}
        </div>
      )}
      {!isLoading && !error && users.length === 0 && (
        <p className="px-4 pb-4 text-sm text-gray-secondary">No suggestions right now.</p>
      )}
      <ul className="mb-3">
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
