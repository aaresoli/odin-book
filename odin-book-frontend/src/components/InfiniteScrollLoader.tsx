import { useCallback, useEffect, useRef } from "react";
import Spinner from "./Spinner";

interface InfiniteScrollLoaderProps {
  hasNextPage?: boolean;
  isFetchingNextPage?: boolean;
  fetchNextPage: () => void;
  noPostsText?: string;
}

export default function InfiniteScrollLoader({
  hasNextPage,
  isFetchingNextPage,
  fetchNextPage,
  noPostsText,
}: InfiniteScrollLoaderProps) {
  const observerTarget = useRef<HTMLDivElement | null>(null);

  const handleObserver = useCallback(
    (entries: IntersectionObserverEntry[]) => {
      const [target] = entries;
      if (target?.isIntersecting && hasNextPage && !isFetchingNextPage) {
        fetchNextPage();
      }
    },
    [fetchNextPage, hasNextPage, isFetchingNextPage],
  );

  useEffect(() => {
    const element = observerTarget.current;
    if (!element) return undefined;
    const observer = new IntersectionObserver(handleObserver, { threshold: 1.0 });
    observer.observe(element);
    return () => observer.unobserve(element);
  }, [handleObserver]);

  return (
    <div ref={observerTarget} className="flex h-16 items-center justify-center">
      {isFetchingNextPage && <Spinner label="Loading more…" />}
      {!hasNextPage && noPostsText && (
        <p className="text-center text-sm text-muted">{noPostsText}</p>
      )}
    </div>
  );
}
