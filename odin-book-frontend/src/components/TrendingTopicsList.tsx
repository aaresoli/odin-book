import { Link } from "react-router-dom";
import { TrendingUp } from "lucide-react";
import Spinner from "./Spinner";
import { useTrendingTopics } from "../features/posts/hooks/usePosts";

const TrendingTopicsList = () => {
  const { data, isLoading, error, refetch } = useTrendingTopics();
  const topics = Array.isArray(data) ? data : [];

  return (
    <section className="mx-4 mt-5 overflow-hidden rounded-2xl border border-white/10 bg-black">
      <h2 className="p-4 text-xl font-bold text-white">What&apos;s happening</h2>
      {isLoading && (
        <div className="flex justify-center pb-4">
          <Spinner />
        </div>
      )}
      {error && (
        <div className="px-4 pb-4 text-sm text-gray-secondary">
          <p>Could not load trends.</p>
          <button type="button" onClick={() => void refetch()} className="mt-2 font-semibold text-btn-blue hover:underline">Try again</button>
        </div>
      )}
      <ul>
        {topics.slice(0, 7).map((topic) => (
          <li key={topic.tag}>
            <Link
              to={`/tag/${encodeURIComponent(topic.tag)}`}
              className="flex items-center justify-between gap-3 px-4 py-3 transition-colors hover:bg-white/5"
            >
              <div className="flex min-w-0 flex-col">
                <span className="text-xs uppercase tracking-wide text-gray-secondary">
                  Trending
                </span>
                <span className="truncate text-base font-semibold text-white">
                  #{topic.tag}
                </span>
                <span className="text-xs text-gray-secondary">
                  {topic.count} {topic.count === 1 ? "post" : "posts"}
                </span>
              </div>
              <TrendingUp size={18} className="text-gray-secondary" />
            </Link>
          </li>
        ))}
        {!isLoading && !error && topics.length === 0 && (
          <li className="px-4 pb-4 text-sm text-gray-secondary">
            Quiet right now. Make a hashtag happen.
          </li>
        )}
      </ul>
    </section>
  );
};

export default TrendingTopicsList;
