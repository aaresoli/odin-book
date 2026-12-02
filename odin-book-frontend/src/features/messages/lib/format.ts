/** Date helpers for DM threads (local time). */

const timeFormatter = new Intl.DateTimeFormat(undefined, { hour: "numeric", minute: "2-digit" });
const weekdayFormatter = new Intl.DateTimeFormat(undefined, { weekday: "long" });
const sameYearFormatter = new Intl.DateTimeFormat(undefined, { weekday: "short", month: "short", day: "numeric" });
const otherYearFormatter = new Intl.DateTimeFormat(undefined, { month: "short", day: "numeric", year: "numeric" });
const fullFormatter = new Intl.DateTimeFormat(undefined, { dateStyle: "full", timeStyle: "short" });

const startOfDay = (date: Date) => new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime();

/** Key that changes when the local calendar day changes. */
export const dayKey = (value: string | Date): string => {
  const date = new Date(value);
  return `${date.getFullYear()}-${date.getMonth()}-${date.getDate()}`;
};

/** "Today", "Yesterday", "Monday" (this week), "Tue, Nov 4", "Nov 4, 2025". */
export const dayLabel = (value: string | Date, now: Date = new Date()): string => {
  const date = new Date(value);
  const days = Math.round((startOfDay(now) - startOfDay(date)) / 86_400_000);
  if (days === 0) return "Today";
  if (days === 1) return "Yesterday";
  if (days > 1 && days < 7) return weekdayFormatter.format(date);
  return date.getFullYear() === now.getFullYear() ? sameYearFormatter.format(date) : otherYearFormatter.format(date);
};

/** "3:04 PM" */
export const timeLabel = (value: string | Date): string => timeFormatter.format(new Date(value));

/** "Monday, November 30, 2026 at 3:04 PM" — tooltips and screen readers. */
export const fullDateLabel = (value: string | Date): string => fullFormatter.format(new Date(value));
