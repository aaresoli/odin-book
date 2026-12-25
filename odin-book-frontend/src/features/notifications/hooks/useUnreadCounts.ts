import { useEffect } from "react";
import useAuth from "../../auth/context/useAuth";
import { useNotificationsUnreadCount } from "./useNotificationsQuery";
import { useMessagesUnreadCount } from "../../messages/hooks/useMessages";

const PREFIX = /^\(\d+\+?\) /;

/**
 * Unread notifications and DMs for the nav badges. Both counts share their query cache, so any
 * number of callers costs one request each.
 */
export const useUnreadCounts = () => {
  const { user } = useAuth();
  const enabled = Boolean(user);
  const { data: notifications = 0 } = useNotificationsUnreadCount(enabled);
  const { data: messages = 0 } = useMessagesUnreadCount(enabled);
  return { notifications, messages };
};

/** Keeps a "(N) " prefix on `document.title` while there's anything unread (UX-34). */
export const useUnreadDocumentTitle = (count: number): void => {
  useEffect(() => {
    const apply = () => {
      const base = document.title.replace(PREFIX, "");
      const next = count > 0 ? `(${count > 99 ? "99+" : count}) ${base}` : base;
      if (document.title !== next) document.title = next;
    };
    apply();
    // Pages set their own titles (useTitle); re-apply the prefix whenever <title> changes.
    const title = document.querySelector("title");
    if (!title || typeof MutationObserver === "undefined") return undefined;
    const observer = new MutationObserver(apply);
    observer.observe(title, { childList: true, characterData: true, subtree: true });
    return () => {
      observer.disconnect();
      document.title = document.title.replace(PREFIX, "");
    };
  }, [count]);
};
