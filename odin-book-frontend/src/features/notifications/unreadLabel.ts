/** Visible count text: 1–99, then "99+". */
export const formatUnread = (count: number): string => (count > 99 ? "99+" : String(count));

/**
 * Spoken suffix for a nav item: " (3 unread)" → "Notifications (3 unread)". Parenthesised so the
 * name reads correctly even when the suffix lives in a separate sr-only element (browsers pad
 * absolutely positioned elements with spaces when computing accessible names).
 */
export const unreadLabel = (count: number): string => (count > 0 ? ` (${formatUnread(count)} unread)` : "");
