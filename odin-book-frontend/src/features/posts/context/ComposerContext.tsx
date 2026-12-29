/* eslint-disable react-refresh/only-export-components -- provider + hooks belong together */
import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from "react";
import type { Post } from "@shared/types";
import useAuth from "../../auth/context/useAuth";

export interface ComposerState {
  isOpen: boolean;
  quotedPost: Post | null;
  /** The post being replied to (its excerpt is shown in the composer). */
  replyTo: Post | null;
  /** `replyTo?.id`, kept for older callers. */
  parentId: string | null;
}

export interface ComposerOpenOptions {
  quotedPost?: Post | null;
  replyTo?: Post | null;
}

export interface ComposerActions {
  open: (options?: ComposerOpenOptions) => void;
  close: () => void;
  setQuotedPost: (post: Post | null) => void;
}

export type ComposerContextValue = ComposerState & ComposerActions;

const closedState: ComposerState = { isOpen: false, quotedPost: null, replyTo: null, parentId: null };

const StateContext = createContext<ComposerState | null>(null);
const ActionsContext = createContext<ComposerActions | null>(null);

/**
 * Global composer dialog state. Actions live in their own context so post cards (which only need
 * `open`) don't re-render when the dialog opens or closes. The composer closes when the session
 * ends or another user signs in, so it never reopens with the previous user's quote or reply.
 */
export const ComposerProvider = ({ children }: { children: ReactNode }) => {
  const [state, setState] = useState<ComposerState>(closedState);
  const { user } = useAuth();
  const userId = user?.id ?? null;
  const [owner, setOwner] = useState(userId);
  if (owner !== userId) {
    setOwner(userId);
    setState(closedState);
  }

  const open = useCallback((options?: ComposerOpenOptions) => {
    const replyTo = options?.replyTo ?? null;
    setState({
      isOpen: true,
      quotedPost: options?.quotedPost ?? null,
      replyTo,
      parentId: replyTo?.id ?? null,
    });
  }, []);

  const close = useCallback(() => setState(closedState), []);

  const setQuotedPost = useCallback((post: Post | null) => {
    setState((prev) => ({ ...prev, quotedPost: post }));
  }, []);

  const actions = useMemo(() => ({ open, close, setQuotedPost }), [close, open, setQuotedPost]);

  return (
    <ActionsContext.Provider value={actions}>
      <StateContext.Provider value={state}>{children}</StateContext.Provider>
    </ActionsContext.Provider>
  );
};

/** Stable actions only (no re-render on open/close). */
export const useComposerActions = (): ComposerActions => {
  const ctx = useContext(ActionsContext);
  if (!ctx) throw new Error("useComposerActions must be used inside a ComposerProvider");
  return ctx;
};

/** State + actions. */
export const useComposer = (): ComposerContextValue => {
  const state = useContext(StateContext);
  const actions = useContext(ActionsContext);
  const value = useMemo(() => (state && actions ? { ...state, ...actions } : null), [actions, state]);
  if (!value) throw new Error("useComposer must be used inside a ComposerProvider");
  return value;
};
