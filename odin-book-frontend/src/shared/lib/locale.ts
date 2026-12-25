/**
 * The first `Intl` date/number formatter a page creates initialises ICU: ~7 ms of main-thread
 * time on a mid-range phone (~27 ms under 4× CPU throttling), paid during the first render of a
 * feed. For `en-US` (the default) the formats the UI needs are produced by hand with identical
 * output, and other locales create their `Intl` formatter on first use.
 */
export const isEnUS = typeof navigator !== "undefined" && navigator.language === "en-US";

/** Lazily constructed `Intl` object (created on first call, then reused). */
export const lazy = <T>(create: () => T): (() => T) => {
  let value: T | undefined;
  return () => (value ??= create());
};
