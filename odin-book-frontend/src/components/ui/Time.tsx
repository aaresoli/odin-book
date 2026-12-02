import { cn } from "../../shared/lib/cn";
import { formatAbsolute, formatRelativeShort, useNow } from "./timeFormat";

export interface TimeProps {
  /** ISO string, epoch ms or Date. */
  value: string | number | Date;
  format?: "relative" | "absolute";
  className?: string;
}

/**
 * Semantic `<time>` with a machine-readable `dateTime`, the full date as a
 * tooltip, and the full date announced to screen readers.
 */
export const Time = ({ value, format = "relative", className }: TimeProps) => {
  const now = useNow(format === "relative" ? 60_000 : 3_600_000);
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return null;
  const absolute = formatAbsolute(date);
  return (
    <time dateTime={date.toISOString()} title={absolute} aria-label={absolute} className={cn(className)}>
      {format === "relative" ? formatRelativeShort(date, now) : absolute}
    </time>
  );
};

export default Time;
