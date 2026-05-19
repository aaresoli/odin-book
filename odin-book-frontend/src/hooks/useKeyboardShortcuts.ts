import { useCallback, useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { useComposer } from "../features/posts/context/ComposerContext";
import useAuth from "../features/auth/context/useAuth";

const isTypingTarget = (target: EventTarget | null): boolean => {
  if (!(target instanceof HTMLElement)) return false;
  if (target.isContentEditable) return true;
  const tag = target.tagName;
  return tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT";
};

export interface KeyboardShortcutsState {
  helpOpen: boolean;
  closeHelp: () => void;
}

const useKeyboardShortcuts = (): KeyboardShortcutsState => {
  const navigate = useNavigate();
  const { user } = useAuth();
  const { open } = useComposer();
  const [pendingPrefix, setPendingPrefix] = useState<string | null>(null);
  const [helpOpen, setHelpOpen] = useState(false);

  const closeHelp = useCallback(() => setHelpOpen(false), []);

  useEffect(() => {
    let prefixTimeout: number | undefined;

    const clearPrefix = () => {
      setPendingPrefix(null);
      if (prefixTimeout) {
        window.clearTimeout(prefixTimeout);
        prefixTimeout = undefined;
      }
    };

    const onKeydown = (event: KeyboardEvent) => {
      if (event.metaKey || event.ctrlKey || event.altKey) return;
      if (isTypingTarget(event.target)) return;

      if (event.key === "?") {
        event.preventDefault();
        setHelpOpen((prev) => !prev);
        return;
      }

      if (event.key === "Escape") {
        clearPrefix();
        setHelpOpen(false);
        return;
      }

      if (event.key === "n") {
        event.preventDefault();
        open();
        return;
      }

      if (event.key === "g") {
        setPendingPrefix("g");
        if (prefixTimeout) window.clearTimeout(prefixTimeout);
        prefixTimeout = window.setTimeout(clearPrefix, 1200);
        return;
      }

      if (pendingPrefix === "g") {
        event.preventDefault();
        clearPrefix();
        switch (event.key) {
          case "h":
            navigate("/home");
            break;
          case "e":
            navigate("/explore");
            break;
          case "n":
            navigate("/notifications");
            break;
          case "m":
            navigate("/messages");
            break;
          case "b":
            navigate("/bookmarks");
            break;
          case "p":
            if (user?.handler) navigate(`/${user.handler}`);
            break;
          default:
            break;
        }
      }
    };

    window.addEventListener("keydown", onKeydown);
    return () => {
      window.removeEventListener("keydown", onKeydown);
      if (prefixTimeout) window.clearTimeout(prefixTimeout);
    };
  }, [navigate, open, pendingPrefix, user?.handler]);

  return { helpOpen, closeHelp };
};

export default useKeyboardShortcuts;
