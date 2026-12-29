import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { Hash, Search, SearchX, X } from "lucide-react";
import { MAX_SEARCH_QUERY_LENGTH, MIN_SEARCH_QUERY_LENGTH } from "@shared/limits";
import type { FeedItem, Post } from "@shared/types";
import { usePostSearch, useTrendingTopics } from "../features/posts/hooks/usePosts";
import useTitle from "../hooks/useTitle";
import useDebouncedValue from "../hooks/useDebouncedValue";
import PostCard from "../features/posts/components/PostCard";
import UserList from "../components/UserList";
import InfiniteList from "../components/InfiniteList";
import { PostSkeletonLoader } from "../components/LoadingSkeleton";
import { EmptyState } from "../components/ui/EmptyState";
import { ErrorState } from "../components/ui/ErrorState";
import { IconButton } from "../components/ui/IconButton";
import { Skeleton } from "../components/ui/Skeleton";
import { VisuallyHidden } from "../components/ui/VisuallyHidden";
import { useSuggestedUsersQuery, useUserSearchQuery } from "../features/social/hooks/useUsersQuery";
import { isApiError } from "../shared/api/ApiError";

/** Normalises "#Vercel" / "vercel" to the bare tag; the UI adds the "#" (FE-16/UX-19). */
const bareTag = (tag: string) => tag.replace(/^#+/, "");

const sectionHeading = "px-4 pb-2 pt-4 text-xl font-extrabold tracking-tight text-fg";

const Trends = () => {
  const { data, isPending, isError, refetch, isRefetching } = useTrendingTopics();
  const topics = Array.isArray(data) ? data : [];
  return (
    <section aria-labelledby="explore-trends" className="border-b border-border pb-2">
      <h2 id="explore-trends" className={sectionHeading}>
        Trends for you
      </h2>
      {isError && !data ? (
        <ErrorState compact title="Couldn't load trends." onRetry={() => void refetch()} retrying={isRefetching} />
      ) : isPending ? (
        <div aria-busy="true" className="space-y-4 px-4 py-2">
          {Array.from({ length: 4 }).map((_, index) => (
            <div key={index} className="space-y-2">
              <Skeleton className="h-3.5 w-28" />
              <Skeleton className="h-3 w-16" />
            </div>
          ))}
        </div>
      ) : topics.length === 0 ? (
        <p className="px-4 pb-3 text-[15px] text-muted">No trends yet. Add a #hashtag to a post to start one.</p>
      ) : (
        <ol>
          {topics.map((topic, index) => {
            const tag = bareTag(topic.tag);
            return (
              <li key={tag}>
                <Link
                  to={`/tag/${encodeURIComponent(tag.toLowerCase())}`}
                  className="flex items-center gap-3 px-4 py-3 transition-colors hover:bg-surface"
                >
                  <span className="flex min-w-0 flex-1 flex-col">
                    <span className="text-[13px] text-muted">{index + 1} · Trending</span>
                    <span className="truncate text-[15px] font-bold text-fg">#{tag}</span>
                    <span className="text-[13px] text-muted">
                      {topic.count} {topic.count === 1 ? "post" : "posts"}
                    </span>
                  </span>
                  <Hash size={18} aria-hidden="true" className="shrink-0 text-muted" />
                </Link>
              </li>
            );
          })}
        </ol>
      )}
    </section>
  );
};

const Suggestions = () => {
  const { data, isPending, isError, refetch, isRefetching } = useSuggestedUsersQuery(8);
  const users = data?.users ?? [];
  if (data && users.length === 0) return null;
  return (
    <section aria-labelledby="explore-follow">
      <h2 id="explore-follow" className={sectionHeading}>
        Suggested for you
      </h2>
      {isError && !data ? (
        <ErrorState compact title="Couldn't load suggestions." onRetry={() => void refetch()} retrying={isRefetching} />
      ) : isPending ? (
        <div aria-busy="true" className="space-y-4 px-4 py-2">
          {Array.from({ length: 3 }).map((_, index) => (
            <div key={index} className="flex items-center gap-3">
              <Skeleton className="h-10 w-10 rounded-full" />
              <Skeleton className="h-3.5 w-32" />
            </div>
          ))}
        </div>
      ) : (
        <UserList users={users} label="Suggested accounts" />
      )}
    </section>
  );
};

const SearchResults = ({ query }: { query: string }) => {
  const people = useUserSearchQuery(query, 5);
  const posts = usePostSearch(query);
  const postList = useMemo(() => posts.data?.pages.flatMap((page) => page.posts) ?? [], [posts.data]);
  const users = people.data?.users ?? [];
  const renderPost = useCallback(
    (post: Post | FeedItem) => <PostCard post={post} key={"feedItemId" in post ? post.feedItemId : post.id} />,
    [],
  );

  const postsTimedOut = isApiError(posts.error) && posts.error.code === "bad_request";
  const loading = people.isPending || posts.isPending;
  const nothing = people.data && posts.data && users.length === 0 && postList.length === 0;

  if (people.isError && !people.data && posts.isError && !posts.data) {
    return (
      <ErrorState
        title={postsTimedOut ? "That search took too long." : "Couldn't search right now."}
        description={postsTimedOut ? "Try a more specific search." : undefined}
        onRetry={() => {
          void people.refetch();
          void posts.refetch();
        }}
        retrying={people.isRefetching || posts.isRefetching}
      />
    );
  }
  if (loading) return <PostSkeletonLoader count={4} />;
  if (nothing) {
    return (
      <EmptyState
        icon={<SearchX size={26} />}
        title={`No results for "${query}"`}
        description="Try searching for something else, or check the spelling."
      />
    );
  }

  return (
    <>
      {users.length > 0 && (
        <section aria-labelledby="explore-people" className="border-b border-border pb-2">
          <h2 id="explore-people" className={sectionHeading}>
            People
          </h2>
          <UserList users={users} label="People" />
        </section>
      )}
      <section aria-labelledby="explore-posts">
        <h2 id="explore-posts" className={sectionHeading}>
          Posts
        </h2>
        {posts.isError && !posts.data ? (
          <ErrorState
            compact
            title={postsTimedOut ? "That search took too long — try something more specific." : "Couldn't load posts."}
            onRetry={() => void posts.refetch()}
            retrying={posts.isRefetching}
          />
        ) : postList.length === 0 ? (
          <p className="px-4 pb-6 text-[15px] text-muted">No posts match &quot;{query}&quot;.</p>
        ) : (
          <InfiniteList
            items={postList}
            renderItem={renderPost}
            hasNextPage={posts.hasNextPage}
            isFetchingNextPage={posts.isFetchingNextPage}
            isFetchNextPageError={posts.isFetchNextPageError}
            fetchNextPage={() => void posts.fetchNextPage()}
            endText=""
          />
        )}
      </section>
    </>
  );
};

/**
 * Explore: trends + suggestions, or search results. The URL (`?q=`) is the source of truth, so
 * results are shareable, Back works and clearing the box clears the search (FE-20).
 */
export default function Explore() {
  const [params, setParams] = useSearchParams();
  const urlQuery = (params.get("q") ?? params.get("search") ?? "").trim();
  const [text, setText] = useState(urlQuery);
  const debounced = useDebouncedValue(text.trim(), 300);
  const lastWritten = useRef(urlQuery);
  const inputRef = useRef<HTMLInputElement>(null);

  useTitle(urlQuery ? `${urlQuery} - Search` : "Explore");

  // URL changed from outside (header search, Back/Forward): mirror it in the box.
  useEffect(() => {
    if (urlQuery !== lastWritten.current) {
      lastWritten.current = urlQuery;
      setText(urlQuery);
    }
  }, [urlQuery]);

  // Typing updates the URL (debounced, replacing the history entry).
  useEffect(() => {
    if (debounced === lastWritten.current) return;
    lastWritten.current = debounced;
    setParams(debounced ? { q: debounced } : {}, { replace: true });
  }, [debounced, setParams]);

  const searching = urlQuery.length >= MIN_SEARCH_QUERY_LENGTH;

  return (
    <div>
      <VisuallyHidden as="h1">Explore</VisuallyHidden>
      <div className="sticky top-0 z-10 border-b border-border bg-black/80 px-4 py-2 backdrop-blur-md">
        <form
          role="search"
          aria-label="Explore search"
          onSubmit={(event) => {
            event.preventDefault();
            const value = text.trim();
            lastWritten.current = value;
            setParams(value ? { q: value } : {}, { replace: true });
          }}
          className="relative"
        >
          <Search size={16} aria-hidden="true" className="absolute left-4 top-1/2 -translate-y-1/2 text-muted" />
          <input
            ref={inputRef}
            type="search"
            aria-label="Search people and posts"
            autoComplete="off"
            enterKeyHint="search"
            maxLength={MAX_SEARCH_QUERY_LENGTH}
            value={text}
            onChange={(event) => setText(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Escape" && text) {
                event.preventDefault();
                setText("");
              }
            }}
            placeholder="Search people and posts"
            className="h-11 w-full rounded-full border border-transparent bg-surface-raised pl-10 pr-11 text-[15px] text-fg outline-hidden placeholder:text-muted focus:border-accent focus:bg-black [&::-webkit-search-cancel-button]:hidden"
          />
          {text && (
            <IconButton
              label="Clear search"
              icon={<X size={16} />}
              size="sm"
              className="absolute right-1.5 top-1/2 -translate-y-1/2"
              onClick={() => {
                setText("");
                inputRef.current?.focus();
              }}
            />
          )}
        </form>
      </div>
      {searching ? (
        <SearchResults query={urlQuery} />
      ) : (
        <>
          {urlQuery.length > 0 && (
            <p className="px-4 pt-3 text-sm text-muted">
              Type at least {MIN_SEARCH_QUERY_LENGTH} characters to search.
            </p>
          )}
          <Trends />
          <Suggestions />
        </>
      )}
    </div>
  );
}
