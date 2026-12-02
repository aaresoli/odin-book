import { useEffect, useState } from "react";

/** Re-renders every `intervalMs` so relative times stay fresh. */
export const useNow = (intervalMs = 60_000): number => {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), intervalMs);
    return () => window.clearInterval(id);
  }, [intervalMs]);
  return now;
};

const absoluteFormatter = new Intl.DateTimeFormat(undefined, {
  hour: "numeric",
  minute: "2-digit",
  month: "short",
  day: "numeric",
  year: "numeric",
});
const sameYearFormatter = new Intl.DateTimeFormat(undefined, { month: "short", day: "numeric" });
const otherYearFormatter = new Intl.DateTimeFormat(undefined, {
  month: "short",
  day: "numeric",
  year: "numeric",
});

/** "3:04 PM, Nov 27, 2026" — used for tooltips and screen readers. */
export const formatAbsolute = (date: Date): string => absoluteFormatter.format(date);

/** Compact X-style relative time: "now", "42s", "5m", "3h", "Nov 27", "Nov 27, 2025". */
export const formatRelativeShort = (date: Date, now: number = Date.now()): string => {
  const seconds = Math.round((now - date.getTime()) / 1000);
  if (seconds < 5) return "now";
  if (seconds < 60) return `${seconds}s`;
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${minutes}m`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h`;
  return date.getFullYear() === new Date(now).getFullYear()
    ? sameYearFormatter.format(date)
    : otherYearFormatter.format(date);
};
