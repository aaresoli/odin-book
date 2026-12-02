import { Link } from "react-router-dom";
import { useTrendingTopics } from "../features/posts/hooks/usePosts";
import { ErrorState } from "./ui/ErrorState";
import { Skeleton } from "./ui/Skeleton";

/** Normalises "#Vercel" / "vercel" to the bare tag. */
const bareTag = (tag: string) => tag.replace(/^#+/, "");

const TrendingTopicsList = () => {
  const { data, isLoading, isError, refetch, isRefetching } = useTrendingTopics();
  const topics = Array.isArray(data) ? data : [];

  return (
    <section
      aria-labelledby="trends-heading"
      className="mx-4 mt-4 overflow-hidden rounded-2xl border border-border"
    >
      <h2 id="trends-heading" className="px-4 pb-1 pt-3 text-xl font-extrabold tracking-tight text-fg">
        Trending on Odin Book
      </h2>
      {isLoading && (
        <div aria-busy="true" className="space-y-4 px-4 py-3">
          {Array.from({ length: 4 }).map((_, index) => (
            <div key={index} className="space-y-2">
              <Skeleton className="h-3.5 w-28" />
              <Skeleton className="h-3 w-16" />
            </div>
          ))}
        </div>
      )}
      {isError && (
        <ErrorState compact title="Couldn't load trends." onRetry={() => void refetch()} retrying={isRefetching} />
      )}
      {!isLoading && !isError && (
        <ol className="pb-2">
          {topics.slice(0, 7).map((topic, index) => {
            const tag = bareTag(topic.tag);
            return (
              <li key={tag}>
                <Link
                  to={`/tag/${encodeURIComponent(tag.toLowerCase())}`}
                  className="flex items-baseline gap-3 px-4 py-2.5 transition-colors hover:bg-surface"
                >
                  <span aria-hidden="true" className="w-4 shrink-0 text-right text-2xs tabular-nums text-muted">
                    {index + 1}
                  </span>
                  <span className="flex min-w-0 flex-col">
                    <span className="truncate text-[15px] font-bold text-fg">#{tag}</span>
                    <span className="text-2xs text-muted">
                      {topic.count} {topic.count === 1 ? "post" : "posts"}
                    </span>
                  </span>
                </Link>
              </li>
            );
          })}
          {topics.length === 0 && (
            <li className="px-4 pb-2 pt-1 text-sm text-muted">
              No trends yet. Add a #hashtag to a post to start one.
            </li>
          )}
        </ol>
      )}
    </section>
  );
};

export default TrendingTopicsList;
