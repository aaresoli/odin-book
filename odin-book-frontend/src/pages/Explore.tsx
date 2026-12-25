import { useCallback, useMemo } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { Search, TrendingUp } from "lucide-react";
import {
  usePostSearch,
  useTrendingTopics,
} from "../features/posts/hooks/usePosts";
import useTitle from "../hooks/useTitle";
import Post from "../components/Post";
import ToggleFollowButton from "../components/ToggleFollowButton";
import AvatarIcon from "../components/Avatar";
import { PostSkeletonLoader } from "../components/LoadingSkeleton";
import {
  useSuggestedUsersQuery,
  useUserSearchQuery,
} from "../features/social/hooks/useUsersQuery";
import useDebouncedValue from "../hooks/useDebouncedValue";
import VirtualizedPostList from "../components/VirtualizedPostList";
import QueryErrorState from "../components/QueryErrorState";
import { formatHandle } from "../utils/formatJoinDate";
import type { Post as PostType } from "../shared/types";

export default function Explore() {
  const [searchParams, setSearchParams] = useSearchParams();
  const searchQuery = searchParams.get("search") || "";
  const debouncedQuery = useDebouncedValue(searchQuery.trim(), 250);
  const isSearching = searchQuery.trim().length >= 2;
  const searchReady = searchQuery.trim() === debouncedQuery;

  const {
    data: userSearchData,
    isLoading: isUsersLoading,
    error: usersError,
    refetch: refetchUsers,
  } = useUserSearchQuery(debouncedQuery);
  const { data: suggestedUsersData } = useSuggestedUsersQuery();
  const { data: trendsData } = useTrendingTopics();

  const {
    status,
    fetchNextPage,
    hasNextPage,
    data,
    isFetchingNextPage,
    error,
    refetch: refetchPosts,
  } = usePostSearch(debouncedQuery);

  useTitle("Explore / Odin Book");

  const posts = useMemo(
    () => data?.pages.flatMap((page) => page.posts) ?? [],
    [data],
  );
  const filteredUsers = isSearching
    ? userSearchData?.users ?? []
    : suggestedUsersData?.users ?? [];
  const topics = Array.isArray(trendsData) ? trendsData : [];

  const renderPost = useCallback(
    (post: PostType) => <Post post={post} key={post.id} />,
    [],
  );
  const hasNoResults =
    isSearching &&
    searchReady &&
    status === "success" &&
    !isUsersLoading &&
    !usersError &&
    filteredUsers.length === 0 &&
    posts.length === 0;
  const showSearchLoading =
    isSearching && (!searchReady || status === "pending" || isUsersLoading);
  const searchError = searchReady && (error || usersError);

  return (
    <>
      <header className="sticky top-0 z-10 flex h-16 items-center border-b border-white/10 bg-black/80 p-4 backdrop-blur">
        <div className="relative w-full">
          <Search size={16} className="absolute left-3 top-3" color="#71767B" />
          <input
            type="search"
            aria-label="Search Odin Book"
            autoComplete="off"
            value={searchQuery}
            onChange={(event) => {
              const next = new URLSearchParams(searchParams);
              const value = event.target.value;
              if (value) next.set("search", value);
              else next.delete("search");
              setSearchParams(next, { replace: true });
            }}
            placeholder="Search users or posts"
            className="h-10 w-full rounded-full border border-gray-secondary bg-black px-9 text-sm text-white outline-none placeholder:text-gray-secondary focus:border-btn-blue"
          />
        </div>
      </header>

      <div>
        {showSearchLoading && <PostSkeletonLoader />}
        {isSearching && searchError && (
          <QueryErrorState
            title="Search is unavailable"
            message={searchError.message}
            onRetry={() => {
              void refetchUsers();
              void refetchPosts();
            }}
          />
        )}

        {!isSearching && topics.length > 0 && (
          <section className="border-b border-white/10 pb-3">
            <h2 className="pl-4 pt-3 text-[20px] font-bold text-white">
              Trends for you
            </h2>
            <ul className="mt-2 space-y-1">
              {topics.map((topic) => (
                <li key={topic.tag}>
                  <Link
                    to={`/tag/${encodeURIComponent(topic.tag)}`}
                    className="flex w-full items-center justify-between px-4 py-3 text-left hover:bg-white/5"
                  >
                    <div>
                      <div className="text-sm text-gray-secondary">Trending</div>
                      <div className="font-semibold text-white">
                        #{topic.tag}
                      </div>
                      <div className="text-sm text-gray-secondary">
                        {topic.count} {topic.count === 1 ? "post" : "posts"}
                      </div>
                    </div>
                    <TrendingUp size={18} className="text-gray-secondary" />
                  </Link>
                </li>
              ))}
            </ul>
          </section>
        )}

        {!showSearchLoading && !searchError && filteredUsers.length > 0 && (
          <section className="pb-3">
            <h2 className="pl-4 pt-3 text-[20px] font-bold text-white">
              {isSearching ? "People" : "Who to follow"}
            </h2>
            <ul>
              {filteredUsers.map((u) => (
                <li key={u.id}>
                  <div className="flex items-center justify-between gap-3 px-4 py-3 transition-colors hover:bg-white/5">
                    <Link to={`/${u.handler}`} className="flex min-w-0 items-center gap-3">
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
                      <div className="flex flex-col">
                        <span className="text-sm font-bold text-white hover:underline">
                          {u.username}
                        </span>
                        <span className="text-sm text-gray-secondary">
                          {formatHandle(u.handler)}
                        </span>
                      </div>
                    </Link>
                    <ToggleFollowButton
                      isFollowing={(u.followers?.length ?? 0) > 0}
                      user={u}
                    />
                  </div>
                </li>
              ))}
            </ul>
          </section>
        )}

        {isSearching && !showSearchLoading && !searchError && posts.length > 0 && (
          <h2 className="border-t border-white/10 pl-4 pt-3 text-[20px] font-bold text-white">
            Posts
          </h2>
        )}
        {hasNoResults && (
          <div className="px-4 py-10 text-center text-gray-secondary">
            No users or posts matched that search.
          </div>
        )}
        {isSearching && !showSearchLoading && !searchError && posts.length > 0 && (
          <VirtualizedPostList
            items={posts}
            renderItem={renderPost}
            hasNextPage={hasNextPage}
            isFetchingNextPage={isFetchingNextPage}
            fetchNextPage={fetchNextPage}
            endText="No more posts found"
            emptyText=""
          />
        )}
      </div>
    </>
  );
}
