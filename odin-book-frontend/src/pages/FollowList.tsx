import { useMemo } from "react";
import { Link, useLocation, useNavigate, useParams } from "react-router-dom";
import { ArrowLeft, Users } from "lucide-react";
import useTitle from "../hooks/useTitle";
import UserList from "../components/UserList";
import InfiniteScrollLoader from "../components/InfiniteScrollLoader";
import { IconButton } from "../components/ui/IconButton";
import { EmptyState } from "../components/ui/EmptyState";
import { ErrorState } from "../components/ui/ErrorState";
import { Skeleton } from "../components/ui/Skeleton";
import useAuth from "../features/auth/context/useAuth";
import { useFollowListQuery, useProfileQuery } from "../features/social/hooks/useUsersQuery";
import { isApiError } from "../shared/api/ApiError";
import { cn } from "../shared/lib/cn";

const ListSkeleton = () => (
  <div aria-busy="true" aria-label="Loading people" className="space-y-5 px-4 py-4">
    {Array.from({ length: 6 }).map((_, index) => (
      <div key={index} className="flex items-center gap-3">
        <Skeleton className="h-10 w-10 rounded-full" />
        <div className="flex-1 space-y-2">
          <Skeleton className="h-3.5 w-32" />
          <Skeleton className="h-3 w-20" />
        </div>
        <Skeleton className="h-8 w-20 rounded-full" />
      </div>
    ))}
  </div>
);

/** `/:handle/followers` and `/:handle/following`, as two link tabs (each is its own URL). */
export default function FollowList() {
  const { handler = "" } = useParams<{ handler: string }>();
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const { user: me } = useAuth();
  const mode: "followers" | "following" = pathname.endsWith("/following") ? "following" : "followers";
  const profileQuery = useProfileQuery(handler);
  const query = useFollowListQuery(handler, mode);
  const users = useMemo(() => query.data?.pages.flatMap((page) => page.users) ?? [], [query.data]);
  const isSelf = me?.handler.toLowerCase() === handler.toLowerCase();
  const name = profileQuery.data?.username ?? `@${handler}`;

  useTitle(mode === "followers" ? `People following @${handler}` : `People followed by @${handler}`);

  const tabs = [
    { id: "followers", label: "Followers" },
    { id: "following", label: "Following" },
  ] as const;

  let body;
  if (query.isError) {
    body =
      isApiError(query.error) && query.error.status === 404 ? (
        <EmptyState title="This account doesn't exist" description={`There's no one with the handle @${handler}.`} />
      ) : (
        <ErrorState
          title="Couldn't load this list."
          onRetry={() => void query.refetch()}
          retrying={query.isRefetching}
        />
      );
  } else if (query.isPending) {
    body = <ListSkeleton />;
  } else {
    body = (
      <>
        <UserList
          users={users}
          label={mode === "followers" ? `Followers of @${handler}` : `Accounts @${handler} follows`}
          empty={
            <EmptyState
              icon={<Users size={26} />}
              title={
                mode === "followers"
                  ? isSelf
                    ? "You don't have any followers yet"
                    : `@${handler} doesn't have any followers yet`
                  : isSelf
                    ? "You aren't following anyone yet"
                    : `@${handler} isn't following anyone yet`
              }
              description={
                mode === "following" && isSelf ? (
                  <>
                    Find people to follow on{" "}
                    <Link to="/explore" className="link-inline">
                      Explore
                    </Link>
                    .
                  </>
                ) : (
                  "When that changes, they'll be listed here."
                )
              }
            />
          }
        />
        {users.length > 0 && (
          <InfiniteScrollLoader
            hasNextPage={query.hasNextPage}
            isFetchingNextPage={query.isFetchingNextPage}
            fetchNextPage={() => void query.fetchNextPage()}
          />
        )}
      </>
    );
  }

  return (
    <div>
      <div className="sticky top-0 z-10 border-b border-border bg-black/80 backdrop-blur-md">
        <div className="flex h-[53px] items-center gap-6 px-2">
          <IconButton
            label="Back"
            icon={<ArrowLeft size={20} />}
            onClick={() => void (window.history.length > 1 ? navigate(-1) : navigate(`/${handler}`))}
          />
          <div className="min-w-0">
            <h1 className="truncate text-[19px] font-bold leading-6 text-fg">{name}</h1>
            <p className="truncate text-[13px] leading-4 text-muted">@{handler}</p>
          </div>
        </div>
        <nav aria-label="Follow lists" className="flex">
          {tabs.map((tab) => (
            <Link
              key={tab.id}
              to={`/${handler}/${tab.id}`}
              replace
              aria-current={mode === tab.id ? "page" : undefined}
              className={cn(
                "relative flex h-[53px] flex-1 items-center justify-center text-[15px] transition-colors hover:bg-surface",
                mode === tab.id ? "font-bold text-fg" : "font-medium text-muted",
              )}
            >
              {tab.label}
              {mode === tab.id && (
                <span aria-hidden="true" className="absolute bottom-0 h-1 w-14 rounded-full bg-accent" />
              )}
            </Link>
          ))}
        </nav>
      </div>
      {body}
    </div>
  );
}
