import { cn } from "../../../shared/lib/cn";

/** Visible count text: 1–99, then "99+". */
export const formatUnread = (count: number): string => (count > 99 ? "99+" : String(count));

/** Spoken suffix for a nav item: ", 3 unread". */
export const unreadLabel = (count: number): string => (count > 0 ? `, ${count} unread` : "");

/** Gold count pill on a nav icon. Decorative: the link carries `unreadLabel` as sr-only text. */
export const UnreadBadge = ({ count, className }: { count: number; className?: string }) =>
  count > 0 ? (
    <span
      aria-hidden="true"
      className={cn(
        "absolute -right-2 -top-1.5 grid h-[18px] min-w-[18px] place-items-center rounded-full bg-accent px-1 text-[11px] font-bold leading-none text-accent-fg ring-2 ring-black",
        className,
      )}
    >
      {formatUnread(count)}
    </span>
  ) : null;

export default UnreadBadge;
