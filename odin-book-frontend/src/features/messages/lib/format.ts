/**
 * Date helpers for DM threads (local time). en-US is formatted by hand (identical output) so a
 * thread renders without initialising ICU; other locales create their formatters on first use
 * (see shared/lib/locale.ts).
 */
import { isEnUS, lazy } from "../../../shared/lib/locale";

const timeFormatter = lazy(() => new Intl.DateTimeFormat(undefined, { hour: "numeric", minute: "2-digit" }));
const weekdayFormatter = lazy(() => new Intl.DateTimeFormat(undefined, { weekday: "long" }));
const sameYearFormatter = lazy(
  () => new Intl.DateTimeFormat(undefined, { weekday: "short", month: "short", day: "numeric" }),
);
const otherYearFormatter = lazy(
  () => new Intl.DateTimeFormat(undefined, { month: "short", day: "numeric", year: "numeric" }),
);
const fullFormatter = lazy(() => new Intl.DateTimeFormat(undefined, { dateStyle: "full", timeStyle: "short" }));

const WEEKDAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const MONTHS = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
];

const enUSTime = (date: Date): string => {
  const hours = date.getHours();
  return `${hours % 12 || 12}:${String(date.getMinutes()).padStart(2, "0")} ${hours < 12 ? "AM" : "PM"}`;
};
const shortMonth = (date: Date) => MONTHS[date.getMonth()].slice(0, 3);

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
  const sameYear = date.getFullYear() === now.getFullYear();
  if (isEnUS) {
    if (days > 1 && days < 7) return WEEKDAYS[date.getDay()];
    return sameYear
      ? `${WEEKDAYS[date.getDay()].slice(0, 3)}, ${shortMonth(date)} ${date.getDate()}`
      : `${shortMonth(date)} ${date.getDate()}, ${date.getFullYear()}`;
  }
  if (days > 1 && days < 7) return weekdayFormatter().format(date);
  return sameYear ? sameYearFormatter().format(date) : otherYearFormatter().format(date);
};

/** "3:04 PM" */
export const timeLabel = (value: string | Date): string =>
  isEnUS ? enUSTime(new Date(value)) : timeFormatter().format(new Date(value));

/** "Monday, November 30, 2026 at 3:04 PM" — tooltips and screen readers. */
export const fullDateLabel = (value: string | Date): string => {
  const date = new Date(value);
  if (!isEnUS) return fullFormatter().format(date);
  return `${WEEKDAYS[date.getDay()]}, ${MONTHS[date.getMonth()]} ${date.getDate()}, ${date.getFullYear()} at ${enUSTime(date)}`;
};
