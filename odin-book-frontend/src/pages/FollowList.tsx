import { useMemo } from "react";
import {
  useLocation,
  useNavigate,
  useParams,
} from "react-router-dom";
import { ArrowLeft, Loader2 } from "lucide-react";
import {
  useFollowersQuery,
  useFollowingQuery,
} from "../features/social/hooks/useUsersQuery";
import useTitle from "../hooks/useTitle";
import UserList from "../components/UserList";
import QueryErrorState from "../components/QueryErrorState";

export default function FollowList() {
  const { handler } = useParams<{ handler: string }>();
  const navigate = useNavigate();
  const location = useLocation();
  const mode: "followers" | "following" = location.pathname.endsWith(
    "/following",
  )
    ? "following"
    : "followers";
  useTitle(`@${handler} · ${mode}`);

  const followersQuery = useFollowersQuery(handler ?? "", mode === "followers");
  const followingQuery = useFollowingQuery(handler ?? "", mode === "following");
  const query = mode === "followers" ? followersQuery : followingQuery;
  const users = useMemo(
    () => query.data?.pages.flatMap((page) => page.users) ?? [],
    [query.data],
  );

  return (
    <>
      <header className="sticky top-0 z-10 flex h-14 items-center gap-3 border-b border-white/10 bg-black/80 pl-2 backdrop-blur">
        <button
          type="button"
          aria-label="Go back"
          className="rounded-full p-2 hover:bg-white/10"
          onClick={() => navigate(-1)}
        >
          <ArrowLeft color="white" size={20} />
        </button>
        <div className="flex flex-col">
          <h1 className="text-[21px] font-bold capitalize text-white">{mode}</h1>
          <span className="text-[13px] text-gray-secondary">@{handler}</span>
        </div>
      </header>
      <div>
        {query.error ? (
          <QueryErrorState
            title={`Could not load ${mode}`}
            message={query.error.message}
            onRetry={() => void query.refetch()}
          />
        ) : query.isLoading ? (
          <div className="flex justify-center py-10">
            <Loader2 className="h-5 w-5 animate-spin text-gray-secondary" />
          </div>
        ) : (
          <>
            <UserList
              users={users}
              emptyText={
                mode === "followers"
                  ? `@${handler} has no followers yet`
                  : `@${handler} isn't following anyone yet`
              }
            />
            {query.hasNextPage && (
              <button
                type="button"
                onClick={() => query.fetchNextPage()}
                className="x-btn-secondary mx-auto my-6 flex"
                disabled={query.isFetchingNextPage}
              >
                {query.isFetchingNextPage ? "Loading..." : "Load more"}
              </button>
            )}
          </>
        )}
      </div>
    </>
  );
}
