import SearchBar from "./SearchBar";
import WhoToFollowList from "./WhoToFollowList";
import TrendingTopicsList from "./TrendingTopicsList";
import { useSuggestedUsersQuery } from "../features/social/hooks/useUsersQuery";

export default function RightSidebar() {
  const { data, isLoading, error, refetch } = useSuggestedUsersQuery();

  return (
    <aside className="sticky top-0 hidden h-screen w-[350px] shrink-0 overflow-y-auto border-l border-white/10 bg-black text-white xl:block">
      <SearchBar />
      <TrendingTopicsList />
      <WhoToFollowList
        data={data?.users}
        isLoading={isLoading}
        error={error?.message}
        onRetry={() => void refetch()}
      />
    </aside>
  );
}
