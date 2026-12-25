import { isEnUS, lazy } from "../../../shared/lib/locale";

const compactFormatter = lazy(
  () => new Intl.NumberFormat(undefined, { notation: "compact", maximumFractionDigits: 1 }),
);

/** "1.2K" style counts (en-US prints small integers as-is, without creating a formatter). */
export const formatCount = (value: number): string =>
  isEnUS && Number.isInteger(value) && Math.abs(value) < 1000 ? String(value) : compactFormatter().format(value);

/** "1 like" / "3 likes". */
export const pluralize = (count: number, singular: string, plural = `${singular}s`): string =>
  `${formatCount(count)} ${count === 1 ? singular : plural}`;
