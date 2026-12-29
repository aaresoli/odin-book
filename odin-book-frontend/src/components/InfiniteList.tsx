import { Fragment, startTransition, useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { NavigationType, useNavigationType } from "react-router-dom";
import { useLatest } from "../hooks/useLatest";
import Spinner from "./Spinner";
import { ErrorState } from "./ui/ErrorState";

interface InfiniteListProps<T> {
  items: T[];
  renderItem: (item: T, index: number) => ReactNode;
  /**
   * Stable row key. Defaults to `feedItemId` (timelines, where a post and its reposts are separate
   * rows), then `id`. Index keys would move per-row state (menus, dialogs) to another post (FE-21).
   */
  getKey?: (item: T, index: number) => string | number;
  hasNextPage?: boolean;
  isFetchingNextPage?: boolean;
  /** The next page failed: it is not requested again until the user retries. */
  isFetchNextPageError?: boolean;
  fetchNextPage: () => void;
  firstCommitRows?: number;
  endText?: string;
  /** Rendered when the list is empty. Strings are shown as muted text. */
  emptyText?: ReactNode;
}

const defaultKey = (item: unknown, index: number): string | number => {
  if (typeof item === "object" && item !== null) {
    const record = item as { feedItemId?: unknown; id?: unknown };
    if (typeof record.feedItemId === "string") return record.feedItemId;
    if (typeof record.id === "string" || typeof record.id === "number") return record.id;
  }
  return index;
};

/** Rows in the first commit: a phone screen and a bit. The rest follow in a transition. */
const FIRST_COMMIT_ROWS = 6;

/** How far below the viewport the next page starts loading. */
const PRELOAD_MARGIN = "0px 0px 1200px 0px";

/**
 * A timeline: every loaded row in document flow, and the next page requested when the end comes
 * within {@link PRELOAD_MARGIN} of the viewport.
 *
 * Not virtualized (it was react-virtuoso): measuring rows and rendering them in a second pass
 * cost ~60 ms of main thread per page load on a mid-range phone, more than rendering the rows
 * themselves, and pages hold 20 posts. Rows are in the DOM, so the router's
 * `<ScrollRestoration>` returns Back to the same place in the feed (FE-21) and find-in-page sees
 * every loaded post. The first commit renders only a screenful of rows; the rest follow in an
 * interruptible transition, except on Back/Forward, where the restored scroll position needs them.
 */
export default function InfiniteList<T>({
  items,
  renderItem,
  getKey,
  hasNextPage,
  isFetchingNextPage,
  isFetchNextPageError,
  fetchNextPage,
  firstCommitRows = FIRST_COMMIT_ROWS,
  endText,
  emptyText,
}: InfiniteListProps<T>) {
  const navigationType = useNavigationType();
  // A history traversal (not the first page load, whose scroll position is the top) restores scroll.
  const [allRows, setAllRows] = useState(
    () => navigationType === NavigationType.Pop && ((window.history.state as { idx?: number } | null)?.idx ?? 0) > 0,
  );
  useEffect(() => {
    if (!allRows) startTransition(() => setAllRows(true));
  }, [allRows]);
  const rows = allRows ? items : items.slice(0, firstCommitRows);

  const sentinelRef = useRef<HTMLDivElement>(null);
  const nearEnd = useRef(false);
  const latestRef = useLatest({
    canLoad: hasNextPage && !isFetchingNextPage && !isFetchNextPageError,
    fetchNextPage,
  });

  const loadMoreIfNeeded = useCallback(() => {
    if (nearEnd.current && latestRef.current.canLoad) latestRef.current.fetchNextPage();
  }, [latestRef]);

  const hasItems = items.length > 0;
  // Observed only once every row is rendered (a partial list would look like its own end).
  useEffect(() => {
    if (!allRows) return;
    const sentinel = sentinelRef.current;
    if (!sentinel || typeof IntersectionObserver === "undefined") return;
    const observer = new IntersectionObserver(
      (entries) => {
        nearEnd.current = entries.some((entry) => entry.isIntersecting);
        loadMoreIfNeeded();
      },
      { rootMargin: PRELOAD_MARGIN },
    );
    observer.observe(sentinel);
    return () => observer.disconnect();
  }, [hasItems, allRows, loadMoreIfNeeded]);

  // A page that did not fill the screen leaves the end in range: no new intersection fires.
  useEffect(loadMoreIfNeeded, [loadMoreIfNeeded, items.length, isFetchingNextPage, isFetchNextPageError, hasNextPage]);

  if (!hasItems && !isFetchingNextPage && !isFetchNextPageError) {
    if (!emptyText) return null;
    return typeof emptyText === "string" ? (
      <p className="px-4 py-10 text-center text-muted">{emptyText}</p>
    ) : (
      <>{emptyText}</>
    );
  }

  return (
    <div>
      {rows.map((item, index) => (
        <Fragment key={getKey ? getKey(item, index) : defaultKey(item, index)}>{renderItem(item, index)}</Fragment>
      ))}
      <div ref={sentinelRef}>
        {isFetchingNextPage ? (
          <div className="flex justify-center py-6">
            <Spinner label="Loading more…" />
          </div>
        ) : isFetchNextPageError ? (
          <ErrorState compact title="Couldn't load more." onRetry={fetchNextPage} className="justify-center py-6" />
        ) : allRows && !hasNextPage && endText && hasItems ? (
          <p className="py-8 text-center text-sm text-muted">{endText}</p>
        ) : (
          <div className="h-4" />
        )}
      </div>
    </div>
  );
}
