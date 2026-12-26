import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { useNavigate } from "react-router-dom";
import { useComposer } from "../features/posts/context/ComposerContext";
import useAuth from "../features/auth/context/useAuth";
import { useLatest } from "./useLatest";

/* ------------------------------------------------------------------------ */
/* Preference: single-key shortcuts can be switched off (WCAG 2.1.4).        */
/* ------------------------------------------------------------------------ */

export const SHORTCUTS_STORAGE_KEY = "odin_book:keyboard_shortcuts";
const PREF_EVENT = "odin-book:shortcuts-pref";

const readEnabled = (): boolean => {
  try {
    return window.localStorage.getItem(SHORTCUTS_STORAGE_KEY) !== "off";
  } catch {
    return true;
  }
};

/** Read the preference outside React. Defaults to enabled. */
export const getShortcutsEnabled = (): boolean => readEnabled();

/** Persist the preference and notify every subscriber (same tab and other tabs). */
export const setShortcutsEnabled = (enabled: boolean): void => {
  try {
    window.localStorage.setItem(SHORTCUTS_STORAGE_KEY, enabled ? "on" : "off");
  } catch {
    // Storage blocked (private mode): the in-memory event still updates this tab.
  }
  window.dispatchEvent(new Event(PREF_EVENT));
};

const subscribe = (callback: () => void) => {
  const onStorage = (event: StorageEvent) => {
    if (event.key === SHORTCUTS_STORAGE_KEY) callback();
  };
  window.addEventListener(PREF_EVENT, callback);
  window.addEventListener("storage", onStorage);
  return () => {
    window.removeEventListener(PREF_EVENT, callback);
    window.removeEventListener("storage", onStorage);
  };
};

/** `[enabled, setEnabled]` for the keyboard-shortcuts preference (e.g. for a Settings page). */
export const useShortcutsPreference = (): [boolean, (enabled: boolean) => void] => {
  const enabled = useSyncExternalStore(subscribe, readEnabled, () => true);
  return [enabled, setShortcutsEnabled];
};

/* ------------------------------------------------------------------------ */
/* Shortcuts                                                                 */
/* ------------------------------------------------------------------------ */

export const SHORTCUT_PREFIX_TIMEOUT_MS = 1200;

export const SHORTCUTS: ReadonlyArray<{ keys: string[]; description: string }> = [
  { keys: ["n"], description: "New post" },
  { keys: ["?"], description: "Show this list" },
  { keys: ["Esc"], description: "Close dialogs and menus" },
  { keys: ["g", "h"], description: "Go to Home" },
  { keys: ["g", "e"], description: "Go to Explore" },
  { keys: ["g", "n"], description: "Go to Notifications" },
  { keys: ["g", "m"], description: "Go to Messages" },
  { keys: ["g", "b"], description: "Go to Bookmarks" },
  { keys: ["g", "p"], description: "Go to your profile" },
];

const isTypingTarget = (target: EventTarget | null): boolean => {
  if (!(target instanceof HTMLElement)) return false;
  if (target.isContentEditable) return true;
  const tag = target.tagName;
  return tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT";
};

const isDialogOpen = (): boolean =>
  document.querySelector(
    '[role="dialog"][data-state="open"], [role="alertdialog"][data-state="open"], [role="menu"][data-state="open"]',
  ) !== null;

export interface KeyboardShortcutsState {
  helpOpen: boolean;
  openHelp: () => void;
  closeHelp: () => void;
  setHelpOpen: (open: boolean) => void;
  enabled: boolean;
}

const useKeyboardShortcuts = (): KeyboardShortcutsState => {
  const navigate = useNavigate();
  const { user } = useAuth();
  const { open } = useComposer();
  const [enabled] = useShortcutsPreference();
  const [helpOpen, setHelpOpen] = useState(false);
  // Kept in refs so arming the prefix never re-subscribes the listener
  // (which used to cancel the reset timer and leave "g" armed forever).
  const prefixRef = useRef<string | null>(null);
  const timerRef = useRef<number | undefined>(undefined);
  const handlerRef = useLatest(user?.handler);

  const openHelp = useCallback(() => setHelpOpen(true), []);
  const closeHelp = useCallback(() => setHelpOpen(false), []);

  useEffect(() => {
    if (!enabled) return undefined;

    const clearPrefix = () => {
      prefixRef.current = null;
      if (timerRef.current !== undefined) {
        window.clearTimeout(timerRef.current);
        timerRef.current = undefined;
      }
    };

    const onKeydown = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.repeat) return;
      if (event.metaKey || event.ctrlKey || event.altKey) return;
      if (isTypingTarget(event.target)) return;
      if (event.key === "Escape") {
        clearPrefix();
        return;
      }
      if (isDialogOpen()) return;

      // A pending "g" wins over every single-key shortcut ("g n" ≠ "n").
      if (prefixRef.current === "g") {
        clearPrefix();
        const routes: Record<string, string | undefined> = {
          h: "/home",
          e: "/explore",
          n: "/notifications",
          m: "/messages",
          b: "/bookmarks",
          p: handlerRef.current ? `/${handlerRef.current}` : undefined,
        };
        const to = routes[event.key];
        if (to) {
          event.preventDefault();
          void navigate(to);
        }
        return;
      }

      switch (event.key) {
        case "?":
          event.preventDefault();
          setHelpOpen(true);
          return;
        case "n":
          event.preventDefault();
          open();
          return;
        case "g":
          prefixRef.current = "g";
          if (timerRef.current !== undefined) window.clearTimeout(timerRef.current);
          timerRef.current = window.setTimeout(clearPrefix, SHORTCUT_PREFIX_TIMEOUT_MS);
          return;
        default:
          return;
      }
    };

    window.addEventListener("keydown", onKeydown);
    return () => {
      window.removeEventListener("keydown", onKeydown);
      clearPrefix();
    };
  }, [enabled, navigate, open, handlerRef]);

  return { helpOpen, openHelp, closeHelp, setHelpOpen, enabled };
};

export default useKeyboardShortcuts;
