import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Spinner from "../components/Spinner";
import useTitle from "../hooks/useTitle";
import Notification from "../components/Notification";
import useAuth from "../features/auth/context/useAuth";
import { useInfiniteNotificationsQuery } from "../features/notifications/hooks/useNotificationsQuery";
import useMarkNotificationsRead from "../features/notifications/hooks/useMarkNotificationsRead";
import VirtualizedPostList from "../components/VirtualizedPostList";
import QueryErrorState from "../components/QueryErrorState";
import type { NotificationItem } from "../shared/types";

type NotificationTab = "all" | "mentions";

export default function Notifications() {
  useTitle("Notifications / Odin Book");
  const { user } = useAuth();
  const [tab, setTab] = useState<NotificationTab>("all");
  const notificationsMutation = useMarkNotificationsRead();
  const hasMarkedRef = useRef(false);

  const {
    data,
    isLoading,
    error,
    fetchNextPage,
    hasNextPage,
    isFetchingNextPage,
    refetch,
  } = useInfiniteNotificationsQuery(
    user?.id ?? "",
    tab === "mentions" ? "MENTION" : undefined,
  );

  const notifications = useMemo(
    () => data?.pages.flatMap((page) => page.notifications) ?? [],
    [data],
  );

  useEffect(() => {
    if (
      !isLoading &&
      !error &&
      data?.pages?.[0] &&
      !data.pages[0].allRead &&
      !hasMarkedRef.current
    ) {
      hasMarkedRef.current = true;
      notificationsMutation.mutate();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isLoading, error, data]);

  const renderNotification = useCallback(
    (notification: NotificationItem) => (
      <Notification n={notification} key={notification.id} />
    ),
    [],
  );

  if (error) {
    return (
      <QueryErrorState
        title="Notifications are unavailable"
        message={error.message}
        onRetry={() => void refetch()}
      />
    );
  }
  if (isLoading || !data) {
    return (
      <div className="flex justify-center pt-20">
        <Spinner />
      </div>
    );
  }
  return (
    <>
      <header className="sticky top-0 z-10 border-b border-white/10 bg-black/80 backdrop-blur">
        <div className="p-4">
          <h1 className="text-[21px] font-bold leading-tight text-white">
            Notifications
          </h1>
        </div>
        <nav role="tablist" aria-label="Notification sections" className="grid grid-cols-2 text-[15px]">
          {(["all", "mentions"] as NotificationTab[]).map((id) => (
            <button
              key={id}
              type="button"
              role="tab"
              aria-selected={tab === id}
              onClick={() => setTab(id)}
              className={`relative h-10 capitalize transition hover:bg-white/5 ${
                tab === id ? "font-bold text-white" : "text-gray-secondary"
              }`}
            >
              {id}
              {tab === id && (
                <span className="absolute inset-x-1/4 bottom-0 h-1 rounded-full bg-btn-blue" />
              )}
            </button>
          ))}
        </nav>
      </header>
      <div>
        <VirtualizedPostList
          items={notifications}
          renderItem={renderNotification}
          hasNextPage={hasNextPage}
          isFetchingNextPage={isFetchingNextPage}
          fetchNextPage={fetchNextPage}
          endText="You're all caught up"
          emptyText={tab === "mentions" ? "No mentions yet" : "No notifications yet"}
        />
      </div>
    </>
  );
}
