import { describe, expect, it } from "vitest";
import { formatAbsolute, formatRelativeShort } from "../components/ui/timeFormat";
import { dayLabel, fullDateLabel, timeLabel } from "../features/messages/lib/format";
import { formatCount } from "../features/posts/lib/media";
import { isEnUS } from "../shared/lib/locale";

// The hand-written en-US formats must print exactly what Intl en-US prints (modulo the narrow
// no-break space newer ICU versions put before AM/PM).
const intl = (options: Intl.DateTimeFormatOptions) => {
  const formatter = new Intl.DateTimeFormat("en-US", options);
  return (date: Date) => formatter.format(date).replace(/\u202f/g, " ");
};

const sampleDates = (): Date[] => {
  const dates: Date[] = [];
  let seed = 42;
  const random = () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646;
  for (let i = 0; i < 400; i++)
    dates.push(new Date(Date.UTC(2020, 0, 1) + Math.floor(random() * 7 * 365 * 86_400_000)));
  // Hour edges (midnight, noon) in local time.
  dates.push(new Date(2026, 0, 5, 0, 7), new Date(2026, 5, 1, 12, 0), new Date(2026, 10, 27, 23, 59));
  return dates;
};

describe("en-US date formatting without Intl", () => {
  it("runs the hand-written path in the test environment", () => {
    expect(isEnUS).toBe(true);
  });

  it("formatAbsolute matches Intl en-US", () => {
    const expected = intl({ hour: "numeric", minute: "2-digit", month: "short", day: "numeric", year: "numeric" });
    for (const date of sampleDates()) expect(formatAbsolute(date)).toBe(expected(date));
  });

  it("formatRelativeShort matches Intl en-US for older dates", () => {
    const sameYear = intl({ month: "short", day: "numeric" });
    const otherYear = intl({ month: "short", day: "numeric", year: "numeric" });
    const now = new Date(2026, 11, 31, 12).getTime();
    for (const date of sampleDates()) {
      if (now - date.getTime() < 86_400_000) continue;
      const expected = date.getFullYear() === 2026 ? sameYear(date) : otherYear(date);
      expect(formatRelativeShort(date, now)).toBe(expected);
    }
  });

  it("DM labels match Intl en-US", () => {
    const time = intl({ hour: "numeric", minute: "2-digit" });
    const full = intl({ dateStyle: "full", timeStyle: "short" });
    const weekday = intl({ weekday: "long" });
    const sameYear = intl({ weekday: "short", month: "short", day: "numeric" });
    const otherYear = intl({ month: "short", day: "numeric", year: "numeric" });
    const now = new Date(2026, 11, 31, 12);
    for (const date of sampleDates()) {
      expect(timeLabel(date)).toBe(time(date));
      expect(fullDateLabel(date)).toBe(full(date));
      const days = Math.round(
        (new Date(2026, 11, 31).getTime() - new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime()) /
          86_400_000,
      );
      if (days < 2) continue;
      const expected = days < 7 ? weekday(date) : date.getFullYear() === 2026 ? sameYear(date) : otherYear(date);
      expect(dayLabel(date, now)).toBe(expected);
    }
  });

  it("formatCount matches Intl compact notation", () => {
    const compact = new Intl.NumberFormat("en-US", { notation: "compact", maximumFractionDigits: 1 });
    for (const value of [0, 1, 7, 42, 999, 1000, 1049, 1050, 12_345, 999_999, 1_200_000, -5])
      expect(formatCount(value)).toBe(compact.format(value));
  });
});
