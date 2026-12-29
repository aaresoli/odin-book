import { useEffect, useLayoutEffect, useRef } from "react";
import { NavigationType, useLocation, useNavigationType } from "react-router-dom";

const STORAGE_KEY = "odin:scroll-positions";
const MAX_ENTRIES = 100;
/** How long a back/forward restore waits for the page to grow tall enough (content rendering). */
const RESTORE_WINDOW_MS = 1000;

const USER_SCROLL_EVENTS = ["wheel", "touchstart", "keydown"] as const;

const readStored = (): Map<string, number> => {
  try {
    const raw = sessionStorage.getItem(STORAGE_KEY);
    return new Map(raw ? (JSON.parse(raw) as Array<[string, number]>) : []);
  } catch {
    return new Map();
  }
};

/** The id a `#hash` points to; a malformed escape (`#%`) is taken literally. */
const hashTargetId = (hash: string): string => {
  const id = hash.slice(1);
  try {
    return decodeURIComponent(id);
  } catch {
    return id;
  }
};

/**
 * Scroll restoration (FE-21): back/forward returns to where that history entry was left, new
 * pages start at the top (or at their `#hash` target), and positions survive a reload
 * (sessionStorage). Positions are recorded as the page scrolls, so the value saved for an entry
 * is never one the browser clamped while the next page replaced the content.
 *
 * A restore can run before the page's content is in the DOM (Preact commits each updated
 * component on its own), so it is retried every frame until the target is reachable, for up to
 * {@link RESTORE_WINDOW_MS} and only until the user scrolls. Positions are not recorded meanwhile.
 */
export function ScrollRestoration() {
  const location = useLocation();
  const navigationType = useNavigationType();
  const positions = useRef<Map<string, number> | null>(null);
  positions.current ??= readStored();
  const currentKey = useRef(location.key);
  /** Cancels the pending back/forward restore, if any. */
  const cancelRestore = useRef<(() => void) | null>(null);

  useEffect(() => {
    const previous = window.history.scrollRestoration;
    window.history.scrollRestoration = "manual";
    let frame = 0;
    const onScroll = () => {
      if (frame || cancelRestore.current) return;
      frame = requestAnimationFrame(() => {
        frame = 0;
        positions.current?.set(currentKey.current, window.scrollY);
      });
    };
    const persist = () => {
      const entries = [...(positions.current ?? [])].slice(-MAX_ENTRIES);
      try {
        sessionStorage.setItem(STORAGE_KEY, JSON.stringify(entries));
      } catch {
        // Storage unavailable: restoration still works within this page load.
      }
    };
    const onUserScroll = () => cancelRestore.current?.();
    window.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("pagehide", persist);
    for (const type of USER_SCROLL_EVENTS) window.addEventListener(type, onUserScroll, { passive: true });
    return () => {
      cancelAnimationFrame(frame);
      cancelRestore.current?.();
      window.removeEventListener("scroll", onScroll);
      window.removeEventListener("pagehide", persist);
      for (const type of USER_SCROLL_EVENTS) window.removeEventListener(type, onUserScroll);
      window.history.scrollRestoration = previous;
    };
  }, []);

  useLayoutEffect(() => {
    currentKey.current = location.key;
    cancelRestore.current?.();
    if (navigationType === NavigationType.Pop) {
      const target = positions.current?.get(location.key) ?? 0;
      window.scrollTo(0, target);
      if (window.scrollY >= target - 1) return;
      const deadline = performance.now() + RESTORE_WINDOW_MS;
      let frame = 0;
      const stop = () => {
        cancelAnimationFrame(frame);
        cancelRestore.current = null;
      };
      const retry = () => {
        window.scrollTo(0, target);
        if (window.scrollY >= target - 1 || performance.now() > deadline) stop();
        else frame = requestAnimationFrame(retry);
      };
      cancelRestore.current = stop;
      frame = requestAnimationFrame(retry);
      return;
    }
    if (location.hash) {
      const target = document.getElementById(hashTargetId(location.hash));
      if (target) {
        target.scrollIntoView();
        return;
      }
    }
    window.scrollTo(0, 0);
  }, [location.key, location.hash, navigationType]);

  return null;
}
