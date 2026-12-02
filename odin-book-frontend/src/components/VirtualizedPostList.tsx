import { useCallback, useRef, type ReactNode } from "react";
import { useLocation } from "react-router-dom";
import { Virtuoso, type StateSnapshot, type VirtuosoHandle } from "react-virtuoso";
import Spinner from "./Spinner";

interface VirtualizedPostListProps<T> {
  items: T[];
  renderItem: (item: T, index: number) => ReactNode;
  /**
   * Stable row key. Defaults to `feedItemId` (timelines, where a post and its reposts are separate
   * rows), then `id`. Index keys would move per-row state (menus, dialogs) to another post (FE-21).
   */
  getKey?: (item: T, index: number) => string | number;
  hasNextPage?: boolean;
  isFetchingNextPage?: boolean;
  fetchNextPage: () => void;
  endText?: string;
  /** Rendered when the list is empty. Strings are shown as muted text. */
  emptyText?: ReactNode;
}

interface FooterContext {
  hasNextPage?: boolean;
  isFetchingNextPage?: boolean;
  endText?: string;
  showEnd: boolean;
}

/** Hoisted so Virtuoso never remounts it; data arrives through `context` (FE-21). */
const Footer = ({ context }: { context?: FooterContext }) => {
  if (context?.isFetchingNextPage) {
    return (
      <div className="flex justify-center py-6">
        <Spinner label="Loading more…" />
      </div>
    );
  }
  if (context && !context.hasNextPage && context.endText && context.showEnd) {
    return <p className="py-8 text-center text-sm text-muted">{context.endText}</p>;
  }
  return <div className="h-4" />;
};

const defaultKey = (item: unknown, index: number): string | number => {
  if (typeof item === "object" && item !== null) {
    const record = item as { feedItemId?: unknown; id?: unknown };
    if (typeof record.feedItemId === "string") return record.feedItemId;
    if (typeof record.id === "string" || typeof record.id === "number") return record.id;
  }
  return index;
};

/**
 * Window-scrolled virtual list position per history entry, so Back from a post returns to the
 * same place in the feed (FE-21). Kept in memory only (a reload starts at the top).
 */
const scrollStates = new Map<string, StateSnapshot>();
const MAX_STATES = 30;

export default function VirtualizedPostList<T>({
  items,
  renderItem,
  getKey,
  hasNextPage,
  isFetchingNextPage,
  fetchNextPage,
  endText,
  emptyText,
}: VirtualizedPostListProps<T>) {
  const location = useLocation();
  const stateKey = location.key;
  const virtuosoRef = useRef<VirtuosoHandle>(null);

  // Snapshot when scrolling settles: by unmount time the router has already reset the scroll.
  const saveState = useCallback(
    (scrolling: boolean) => {
      if (scrolling) return;
      virtuosoRef.current?.getState((snapshot) => {
        scrollStates.delete(stateKey);
        scrollStates.set(stateKey, snapshot);
        if (scrollStates.size > MAX_STATES) {
          const oldest = scrollStates.keys().next().value;
          if (oldest !== undefined) scrollStates.delete(oldest);
        }
      });
    },
    [stateKey],
  );

  if (!items.length && !isFetchingNextPage) {
    if (!emptyText) return null;
    return typeof emptyText === "string" ? (
      <p className="px-4 py-10 text-center text-muted">{emptyText}</p>
    ) : (
      <>{emptyText}</>
    );
  }

  return (
    <Virtuoso
      ref={virtuosoRef}
      useWindowScroll
      data={items}
      restoreStateFrom={scrollStates.get(stateKey)}
      isScrolling={saveState}
      increaseViewportBy={{ top: 600, bottom: 800 }}
      computeItemKey={(index, item) => (getKey ? getKey(item, index) : defaultKey(item, index))}
      endReached={() => {
        if (hasNextPage && !isFetchingNextPage) fetchNextPage();
      }}
      itemContent={(index, item) => renderItem(item, index)}
      context={{ hasNextPage, isFetchingNextPage, endText, showEnd: items.length > 0 }}
      components={{ Footer }}
    />
  );
}
