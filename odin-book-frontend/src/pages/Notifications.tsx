import { useEffect, useId, useMemo, useRef, useState } from "react";
import { useSearchParams } from "react-router-dom";
import * as Tabs from "../components/ui/Tabs";
import { AtSign, Bell, CheckCheck } from "lucide-react";
import type { NotificationType } from "@shared/types";
import useTitle from "../hooks/useTitle";
import Notification from "../components/Notification";
import InfiniteScrollLoader from "../components/InfiniteScrollLoader";
import { EmptyState } from "../components/ui/EmptyState";
import { ErrorState } from "../components/ui/ErrorState";
import { IconButton } from "../components/ui/IconButton";
import { TabPanel } from "../components/ui/TabPanel";
import { tabTriggerProps } from "../components/ui/tabIds";
import { Skeleton } from "../components/ui/Skeleton";
import { useInfiniteNotificationsQuery } from "../features/notifications/hooks/useNotificationsQuery";
import useMarkNotificationsRead from "../features/notifications/hooks/useMarkNotificationsRead";

type NotificationTab = "all" | "mentions";

/** "Mentions" = posts that address you: mentions, replies and quotes. */
const MENTION_TYPES: ReadonlySet<NotificationType> = new Set(["MENTION", "REPLY", "QUOTE"]);

const useDocumentVisible = () => {
  const [visible, setVisible] = useState(() => document.visibilityState !== "hidden");
  useEffect(() => {
    const update = () => setVisible(document.visibilityState !== "hidden");
    document.addEventListener("visibilitychange", update);
    return () => document.removeEventListener("visibilitychange", update);
  }, []);
  return visible;
};

const NotificationsSkeleton = () => (
  <div aria-busy="true" aria-label="Loading notifications" className="divide-y divide-border">
    {Array.from({ length: 6 }).map((_, index) => (
      <div key={index} className="flex gap-3 px-4 py-4">
        <Skeleton className="ml-3 h-7 w-7 rounded-full" />
        <div className="flex-1 space-y-2.5">
          <Skeleton className="h-8 w-8 rounded-full" />
          <Skeleton className="h-3.5 w-3/5" />
          <Skeleton className="h-3 w-4/5" />
        </div>
      </div>
    ))}
  </div>
);

export default function Notifications() {
  useTitle("Notifications");
  const tabsId = useId();
  const [searchParams, setSearchParams] = useSearchParams();
  const tab: NotificationTab = searchParams.get("tab") === "mentions" ? "mentions" : "all";
  const query = useInfiniteNotificationsQuery();
  const markRead = useMarkNotificationsRead();
  const visible = useDocumentVisible();
  // Ids that were unread while this page was open: they stay highlighted after "read-all".
  const [fresh, setFresh] = useState<ReadonlySet<string>>(() => new Set());

  const notifications = useMemo(() => query.data?.pages.flatMap((page) => page.notifications) ?? [], [query.data]);
  const unreadCount = query.data?.pages[0]?.unreadCount ?? 0;

  useEffect(() => {
    const unread = notifications.filter((n) => !n.isRead && !fresh.has(n.id));
    if (unread.length) setFresh((prev) => new Set([...prev, ...unread.map((n) => n.id)]));
  }, [notifications, fresh]);

  // Viewing the page reads everything — also notifications that arrive while it's open.
  // One attempt per distinct state, so a failing request doesn't loop.
  const { mutate: markAllRead, isPending: marking } = markRead;
  const lastAttempt = useRef<string | null>(null);
  const attemptKey = `${unreadCount}:${notifications[0]?.id ?? ""}`;
  useEffect(() => {
    if (!visible || unreadCount === 0 || marking || lastAttempt.current === attemptKey) return;
    lastAttempt.current = attemptKey;
    markAllRead();
  }, [visible, unreadCount, marking, markAllRead, attemptKey]);

  const filtered = useMemo(
    () => (tab === "mentions" ? notifications.filter((n) => MENTION_TYPES.has(n.type)) : notifications),
    [notifications, tab],
  );

  let body;
  if (query.isError) {
    body = (
      <ErrorState
        title="Couldn't load notifications."
        onRetry={() => void query.refetch()}
        retrying={query.isRefetching}
      />
    );
  } else if (query.isPending) {
    body = <NotificationsSkeleton />;
  } else if (filtered.length === 0 && !query.hasNextPage) {
    body =
      tab === "mentions" ? (
        <EmptyState
          icon={<AtSign size={26} />}
          title="Nothing to see here — yet"
          description="When someone mentions you, replies to you or quotes your post, you'll find it here."
        />
      ) : (
        <EmptyState
          icon={<Bell size={26} />}
          title="No notifications yet"
          description="Likes, reposts, replies, quotes, mentions and new followers will show up here."
        />
      );
  } else {
    body = (
      <>
        <ul aria-label={tab === "mentions" ? "Mentions" : "All notifications"}>
          {filtered.map((n) => (
            <li key={n.id}>
              <Notification n={n} highlight={fresh.has(n.id)} />
            </li>
          ))}
        </ul>
        <InfiniteScrollLoader
          hasNextPage={query.hasNextPage}
          isFetchingNextPage={query.isFetchingNextPage}
          fetchNextPage={() => void query.fetchNextPage()}
          noPostsText={filtered.length > 0 ? "You're all caught up" : undefined}
        />
      </>
    );
  }

  return (
    <div>
      <Tabs.Root
        value={tab}
        onValueChange={(value) => setSearchParams(value === "mentions" ? { tab: "mentions" } : {}, { replace: true })}
      >
        <div className="sticky top-0 z-10 border-b border-border bg-black/80 backdrop-blur-md">
          <div className="flex h-[53px] items-center justify-between px-4">
            <h1 className="text-xl font-bold text-fg">Notifications</h1>
            <IconButton
              label="Mark all as read"
              icon={<CheckCheck size={20} />}
              disabled={unreadCount === 0 || marking}
              onClick={() => markAllRead()}
            />
          </div>
          <Tabs.List aria-label="Notification filters" className="flex">
            {(
              [
                ["all", "All"],
                ["mentions", "Mentions"],
              ] as const
            ).map(([id, label]) => (
              <Tabs.Trigger
                key={id}
                value={id}
                {...tabTriggerProps(tabsId, id)}
                className="group relative flex h-[53px] flex-1 items-center justify-center text-[15px] font-medium text-muted transition-colors hover:bg-surface data-[state=active]:font-bold data-[state=active]:text-fg"
              >
                {label}
                <span
                  aria-hidden="true"
                  className="absolute bottom-0 h-1 w-14 rounded-full bg-accent opacity-0 group-data-[state=active]:opacity-100"
                />
              </Tabs.Trigger>
            ))}
          </Tabs.List>
        </div>
        <TabPanel base={tabsId} value={tab} className="outline-none" tabIndex={-1}>
          {body}
        </TabPanel>
      </Tabs.Root>
    </div>
  );
}
