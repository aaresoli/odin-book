import SearchBar from "./SearchBar";
import WhoToFollowList from "./WhoToFollowList";
import TrendingTopicsList from "./TrendingTopicsList";
import { useSuggestedUsersQuery } from "../features/social/hooks/useUsersQuery";

export default function RightSidebar() {
  const { data, isLoading, isError, refetch, isRefetching } = useSuggestedUsersQuery();

  return (
    <aside
      aria-label="Trends and suggestions"
      className="sticky top-0 hidden h-dvh w-[300px] shrink-0 overflow-y-auto pb-6 pl-2 text-fg min-[1000px]:block xl:w-[350px] xl:pl-4"
    >
      <SearchBar />
      <TrendingTopicsList />
      <WhoToFollowList
        data={data?.users}
        isLoading={isLoading}
        isError={isError && !data}
        onRetry={() => void refetch()}
        retrying={isRefetching}
      />
    </aside>
  );
}
