/** Visible count text: 1–99, then "99+". */
export const formatUnread = (count: number): string => (count > 99 ? "99+" : String(count));

/** Spoken suffix for a nav item: ", 3 unread". */
export const unreadLabel = (count: number): string => (count > 0 ? `, ${count} unread` : "");
