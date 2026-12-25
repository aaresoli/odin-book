import { useEffect, useState } from "react";
import { isEnUS, lazy } from "../../shared/lib/locale";

/** Re-renders every `intervalMs` so relative times stay fresh. */
export const useNow = (intervalMs = 60_000): number => {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), intervalMs);
    return () => window.clearInterval(id);
  }, [intervalMs]);
  return now;
};

// Locale formatters, only for non-en-US browsers (see shared/lib/locale.ts).
const absoluteFormatter = lazy(
  () =>
    new Intl.DateTimeFormat(undefined, {
      hour: "numeric",
      minute: "2-digit",
      month: "short",
      day: "numeric",
      year: "numeric",
    }),
);
const sameYearFormatter = lazy(() => new Intl.DateTimeFormat(undefined, { month: "short", day: "numeric" }));
const otherYearFormatter = lazy(
  () => new Intl.DateTimeFormat(undefined, { month: "short", day: "numeric", year: "numeric" }),
);

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** en-US "Nov 27" / "Nov 27, 2025" (what `Intl.DateTimeFormat("en-US", …)` prints). */
const enUSDate = (date: Date, withYear: boolean): string =>
  `${MONTHS[date.getMonth()]} ${date.getDate()}${withYear ? `, ${date.getFullYear()}` : ""}`;

/** en-US "3:04 PM". */
const enUSTime = (date: Date): string => {
  const hours = date.getHours();
  const minutes = String(date.getMinutes()).padStart(2, "0");
  return `${hours % 12 || 12}:${minutes} ${hours < 12 ? "AM" : "PM"}`;
};

/** "Nov 27, 2026, 3:04 PM" — used for tooltips and screen readers. */
export const formatAbsolute = (date: Date): string =>
  isEnUS ? `${enUSDate(date, true)}, ${enUSTime(date)}` : absoluteFormatter().format(date);

/** Compact X-style relative time: "now", "42s", "5m", "3h", "Nov 27", "Nov 27, 2025". */
export const formatRelativeShort = (date: Date, now: number = Date.now()): string => {
  const seconds = Math.round((now - date.getTime()) / 1000);
  if (seconds < 5) return "now";
  if (seconds < 60) return `${seconds}s`;
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${minutes}m`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h`;
  const sameYear = date.getFullYear() === new Date(now).getFullYear();
  if (isEnUS) return enUSDate(date, !sameYear);
  return sameYear ? sameYearFormatter().format(date) : otherYearFormatter().format(date);
};
