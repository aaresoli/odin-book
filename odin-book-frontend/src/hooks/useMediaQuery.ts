import { useSyncExternalStore } from "react";

interface QueryStore {
  matches: boolean;
  subscribe: (onChange: () => void) => () => void;
  getSnapshot: () => boolean;
}

const stores = new Map<string, QueryStore>();

/**
 * One `MediaQueryList` per query. Its value is cached and updated from `change` events, so
 * rendering never reads `matches` (a read can force a style recalculation mid-commit).
 */
const storeFor = (query: string): QueryStore => {
  let store = stores.get(query);
  if (store) return store;
  const list = window.matchMedia(query);
  const listeners = new Set<() => void>();
  const created: QueryStore = {
    matches: list.matches,
    subscribe: (onChange) => {
      listeners.add(onChange);
      return () => listeners.delete(onChange);
    },
    getSnapshot: () => created.matches,
  };
  list.addEventListener?.("change", (event) => {
    created.matches = event.matches;
    listeners.forEach((listener) => listener());
  });
  stores.set(query, created);
  store = created;
  return store;
};

/**
 * Whether a media query matches, kept current on resize. Layout regions that CSS would hide at a
 * breakpoint use it to not render at all there: no React work, no layout, and no data requests
 * for content the viewer cannot see (the sidebars on a phone).
 */
export function useMediaQuery(query: string): boolean {
  const store = storeFor(query);
  return useSyncExternalStore(store.subscribe, store.getSnapshot);
}

/** Tailwind breakpoints the layout switches at (keep in sync with the classes they replace). */
export const SM_UP = "(min-width: 640px)";
export const RIGHT_SIDEBAR_UP = "(min-width: 1000px)";
/** Messages shows the list and the thread side by side, in the space of the right sidebar (also in `boot.ts`). */
export const TWO_PANE_UP = RIGHT_SIDEBAR_UP;
