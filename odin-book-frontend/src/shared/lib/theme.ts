import { useSyncExternalStore } from "react";
import { useMediaQuery } from "../../hooks/useMediaQuery";

/**
 * The colour theme chosen in Settings. "system" (nothing stored) leaves `data-theme` off <html>, so
 * the CSS follows `prefers-color-scheme` by itself. `public/theme.js` applies a stored choice
 * before the first paint; this module applies later changes, also from other tabs.
 */
export type Theme = "system" | "light" | "dark";

export const THEME_STORAGE_KEY = "odin_book:theme";
const PAGE_COLORS = { light: "#ffffff", dark: "#000000" };

/** A choice localStorage rejected (blocked or full): it applies in this tab until a reload. */
let unsaved: Theme | null = null;
const listeners = new Set<() => void>();

export const getTheme = (): Theme => {
  if (unsaved) return unsaved;
  try {
    const stored = localStorage.getItem(THEME_STORAGE_KEY);
    return stored === "light" || stored === "dark" ? stored : "system";
  } catch {
    return "system";
  }
};

const apply = (): void => {
  const theme = getTheme();
  const root = document.documentElement;
  if (theme === "system") delete root.dataset.theme;
  else root.dataset.theme = theme;
  // index.html has one theme-color per system scheme, the light one behind a media query.
  for (const meta of document.querySelectorAll<HTMLMetaElement>('meta[name="theme-color"]')) {
    meta.content = PAGE_COLORS[theme === "system" ? (meta.hasAttribute("media") ? "light" : "dark") : theme];
  }
  const scheme = document.querySelector<HTMLMetaElement>('meta[name="color-scheme"]');
  if (scheme) scheme.content = theme === "system" ? "dark light" : theme;
  listeners.forEach((listener) => listener());
};

export const setTheme = (theme: Theme): void => {
  unsaved = null;
  try {
    if (theme === "system") localStorage.removeItem(THEME_STORAGE_KEY);
    else localStorage.setItem(THEME_STORAGE_KEY, theme);
  } catch {
    unsaved = theme;
  }
  apply();
};

/** Follows a change made in another tab. */
export const installThemeSync = (): (() => void) => {
  const onStorage = (event: StorageEvent) => {
    // `key` is null when the whole storage was cleared.
    if (event.key !== THEME_STORAGE_KEY && event.key !== null) return;
    unsaved = null;
    apply();
  };
  window.addEventListener("storage", onStorage);
  return () => window.removeEventListener("storage", onStorage);
};

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};

/** The choice itself, for the Settings control. */
export const useTheme = (): Theme => useSyncExternalStore(subscribe, getTheme);

/** The theme on screen, for libraries that need to be told (toasts, the emoji picker). */
export const useResolvedTheme = (): "light" | "dark" => {
  const theme = useTheme();
  const systemIsLight = useMediaQuery("(prefers-color-scheme: light)");
  return theme === "system" ? (systemIsLight ? "light" : "dark") : theme;
};
