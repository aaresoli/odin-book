import { Link } from "react-router-dom";
import ToggleFollowButton from "./ToggleFollowButton";
import AvatarIcon from "./Avatar";
import { ErrorState } from "./ui/ErrorState";
import { Skeleton } from "./ui/Skeleton";
import { formatHandle } from "../utils/formatJoinDate";
import type { PublicUser } from "../shared/types";

interface WhoToFollowListProps {
  data?: PublicUser[];
  isLoading?: boolean;
  isError?: boolean;
  onRetry?: () => void;
  retrying?: boolean;
}

const WhoToFollowList = ({ data, isLoading, isError, onRetry, retrying }: WhoToFollowListProps) => {
  const users = !isLoading && data ? data.slice(0, 8) : [];

  return (
    <section
      aria-labelledby="who-to-follow-heading"
      className="mx-4 mt-4 overflow-hidden rounded-2xl border border-border"
    >
      <h2 id="who-to-follow-heading" className="px-4 pb-1 pt-3 text-xl font-extrabold tracking-tight text-fg">
        Who to follow
      </h2>
      {isLoading && (
        <div aria-busy="true" className="space-y-4 px-4 py-3">
          {Array.from({ length: 3 }).map((_, index) => (
            <div key={index} className="flex items-center gap-3">
              <Skeleton className="h-10 w-10 rounded-full" />
              <div className="flex-1 space-y-2">
                <Skeleton className="h-3.5 w-24" />
                <Skeleton className="h-3 w-16" />
              </div>
            </div>
          ))}
        </div>
      )}
      {isError && !isLoading && (
        <ErrorState compact title="Couldn't load suggestions." onRetry={onRetry} retrying={retrying} />
      )}
      {!isLoading && !isError && (
        <ul className="pb-2">
          {users.map((u) => (
            <li
              key={u.id}
              className="flex items-center justify-between gap-3 px-4 py-3 transition-colors hover:bg-white/[0.04]"
            >
              <Link to={`/${u.handler}`} className="flex min-w-0 items-center gap-3">
                <span className="shrink-0">
                  {u.avatar ? (
                    <img
                      src={u.avatar}
                      alt=""
                      loading="lazy"
                      decoding="async"
                      className="h-10 w-10 rounded-full object-cover"
                    />
                  ) : (
                    <AvatarIcon size={40} />
                  )}
                </span>
                <span className="flex min-w-0 flex-col">
                  <span className="truncate text-[15px] font-bold text-fg hover:underline">{u.username}</span>
                  <span className="truncate text-[15px] text-muted">{formatHandle(u.handler)}</span>
                </span>
              </Link>
              <ToggleFollowButton isFollowing={(u.followers?.length ?? 0) > 0} user={u} />
            </li>
          ))}
          {users.length === 0 && (
            <li className="px-4 pb-2 pt-1 text-sm text-muted">You&apos;re following everyone we&apos;d suggest.</li>
          )}
        </ul>
      )}
    </section>
  );
};

export default WhoToFollowList;
