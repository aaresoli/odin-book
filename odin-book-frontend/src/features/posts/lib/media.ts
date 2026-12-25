/**
 * Delivery helpers for media (FE-27).
 *
 * Cloudinary URLs get `f_auto,q_auto` (modern format, sensible quality) and a width limit, so a
 * 40px avatar or a 600px feed image never downloads the multi-megabyte original. Other hosts
 * (Giphy, Unsplash seed images) are returned unchanged.
 */
import { isEnUS, lazy } from "../../../shared/lib/locale";

const CLOUDINARY_UPLOAD = /^(https:\/\/res\.cloudinary\.com\/[^/]+\/image\/upload\/)(.*)$/;
/** A transformation segment already present (e.g. `c_fill,w_200/`), as opposed to `v123/` or a folder. */
const HAS_TRANSFORM = /^[a-z]{1,3}_[^/]*\//;

export const cloudinaryUrl = (url: string, width: number): string => {
  const match = CLOUDINARY_UPLOAD.exec(url);
  if (!match || HAS_TRANSFORM.test(match[2])) return url;
  return `${match[1]}f_auto,q_auto,c_limit,w_${Math.round(width)}/${match[2]}`;
};

/** `srcSet` for responsive images (only for Cloudinary URLs). */
export const cloudinarySrcSet = (url: string, widths: number[]): string | undefined => {
  if (!CLOUDINARY_UPLOAD.test(url)) return undefined;
  return widths.map((w) => `${cloudinaryUrl(url, w)} ${w}w`).join(", ");
};

const compactFormatter = lazy(
  () => new Intl.NumberFormat(undefined, { notation: "compact", maximumFractionDigits: 1 }),
);

/** "1.2K" style counts (en-US prints small integers as-is, without creating a formatter). */
export const formatCount = (value: number): string =>
  isEnUS && Number.isInteger(value) && Math.abs(value) < 1000 ? String(value) : compactFormatter().format(value);

/** "1 like" / "3 likes". */
export const pluralize = (count: number, singular: string, plural = `${singular}s`): string =>
  `${formatCount(count)} ${count === 1 ? singular : plural}`;
