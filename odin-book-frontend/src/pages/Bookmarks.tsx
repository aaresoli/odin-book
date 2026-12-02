import { useState } from "react";
import { Bookmark, Search, SearchX } from "lucide-react";
import useTitle from "../hooks/useTitle";
import useDebouncedValue from "../hooks/useDebouncedValue";
import useAuth from "../features/auth/context/useAuth";
import { useBookmarksFeed } from "../features/posts/hooks/usePosts";
import PostList from "../features/posts/components/PostList";
import { EmptyState } from "../components/ui/EmptyState";

/** The viewer's bookmarks (newest bookmark first), filterable by text. */
export default function Bookmarks() {
  const { user } = useAuth();
  const [filter, setFilter] = useState("");
  const debounced = useDebouncedValue(filter.trim(), 300);
  const query = useBookmarksFeed(debounced);
  useTitle("Bookmarks");

  const empty = debounced ? (
    <EmptyState
      icon={<SearchX size={26} />}
      title="No matches"
      description={`None of your bookmarks mention “${debounced}”.`}
    />
  ) : (
    <EmptyState
      icon={<Bookmark size={26} />}
      title="Save posts for later"
      description="Bookmark posts to easily find them again in the future."
    />
  );

  return (
    <div>
      <div className="sticky top-0 z-10 border-b border-border bg-black/80 px-4 pb-3 pt-2 backdrop-blur-md">
        <h1 className="text-xl font-bold leading-tight text-fg">Bookmarks</h1>
        {user && <p className="text-[13px] leading-tight text-muted">@{user.handler}</p>}
        <div className="relative mt-3">
          <Search
            size={16}
            aria-hidden="true"
            className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-muted"
          />
          <input
            type="search"
            aria-label="Search bookmarks"
            autoComplete="off"
            value={filter}
            onChange={(event) => setFilter(event.target.value)}
            placeholder="Search bookmarks"
            maxLength={100}
            className="field h-10 rounded-full pl-10"
          />
        </div>
      </div>
      <PostList
        query={query}
        empty={empty}
        endText="That's all your bookmarks"
        errorTitle="Couldn't load your bookmarks."
      />
    </div>
  );
}
