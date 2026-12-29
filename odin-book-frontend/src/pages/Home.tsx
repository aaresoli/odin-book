import * as Tabs from "../components/ui/Tabs";
import { useId } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { Sparkles, Users } from "lucide-react";
import useTitle from "../hooks/useTitle";
import { usePostsFeed } from "../features/posts/hooks/usePosts";
import type { HomeFeedType } from "../features/posts/api/postsApi";
import CreatePost from "../features/posts/components/CreatePost";
import PostList from "../features/posts/components/PostList";
import { EmptyState } from "../components/ui/EmptyState";
import { VisuallyHidden } from "../components/ui/VisuallyHidden";
import { TabPanel } from "../components/ui/TabPanel";
import { tabTriggerProps } from "../components/ui/tabIds";
import { buttonClasses } from "../components/ui/buttonClasses";

const FEEDS: { value: HomeFeedType; label: string }[] = [
  { value: "for-you", label: "For you" },
  { value: "following", label: "Following" },
];

const Feed = ({ feedType }: { feedType: HomeFeedType }) => {
  const query = usePostsFeed(feedType);
  const empty =
    feedType === "following" ? (
      <EmptyState
        icon={<Users size={26} />}
        title="Welcome to your timeline"
        description="Posts and reposts from people you follow show up here."
        action={
          <Link to="/explore" className={buttonClasses()}>
            Find people to follow
          </Link>
        }
      />
    ) : (
      <EmptyState
        icon={<Sparkles size={26} />}
        title="Nothing here yet"
        description="Be the first to post something."
      />
    );
  return (
    <PostList query={query} empty={empty} endText="You're all caught up" errorTitle="Couldn't load your timeline." />
  );
};

/** Home: the composer plus the "For you" / "Following" timelines (UX-22: real tabs, in the URL). */
export default function Home() {
  const [params, setParams] = useSearchParams();
  const tabsId = useId();
  const feedType: HomeFeedType = params.get("feed") === "following" ? "following" : "for-you";
  useTitle("Home");

  return (
    <div>
      <VisuallyHidden as="h1">Home</VisuallyHidden>
      <Tabs.Root
        value={feedType}
        onValueChange={(value) => setParams(value === "following" ? { feed: "following" } : {}, { replace: true })}
      >
        <Tabs.List
          aria-label="Timelines"
          className="sticky top-0 z-10 grid h-[53px] grid-cols-2 border-b border-border bg-header backdrop-blur-md"
        >
          {FEEDS.map(({ value, label }) => (
            <Tabs.Trigger
              key={value}
              value={value}
              {...tabTriggerProps(tabsId, value)}
              className="group relative flex items-center justify-center text-[15px] font-medium text-muted transition-colors hover:bg-tint/4 data-[state=active]:font-bold data-[state=active]:text-fg"
            >
              {label}
              <span
                aria-hidden="true"
                className="absolute bottom-0 left-1/2 hidden h-1 w-14 -translate-x-1/2 rounded-full bg-accent-ink group-data-[state=active]:block"
              />
            </Tabs.Trigger>
          ))}
        </Tabs.List>
        <CreatePost />
        <TabPanel
          key={feedType}
          base={tabsId}
          value={feedType}
          className="outline-hidden focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent-ink"
        >
          <Feed feedType={feedType} />
        </TabPanel>
      </Tabs.Root>
    </div>
  );
}
