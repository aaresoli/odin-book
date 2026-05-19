import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from "react";
import type { Post } from "../../../shared/types";

export interface ComposerState {
  isOpen: boolean;
  quotedPost: Post | null;
  parentId: string | null;
}

export interface ComposerContextValue extends ComposerState {
  open: (options?: { quotedPost?: Post | null; parentId?: string | null }) => void;
  close: () => void;
  setQuotedPost: (post: Post | null) => void;
}

const ComposerContext = createContext<ComposerContextValue | null>(null);

interface ComposerProviderProps {
  children: ReactNode;
}

export const ComposerProvider = ({ children }: ComposerProviderProps) => {
  const [state, setState] = useState<ComposerState>({
    isOpen: false,
    quotedPost: null,
    parentId: null,
  });

  const open: ComposerContextValue["open"] = useCallback((options) => {
    setState({
      isOpen: true,
      quotedPost: options?.quotedPost ?? null,
      parentId: options?.parentId ?? null,
    });
  }, []);

  const close = useCallback(() => {
    setState({ isOpen: false, quotedPost: null, parentId: null });
  }, []);

  const setQuotedPost = useCallback((post: Post | null) => {
    setState((prev) => ({ ...prev, quotedPost: post }));
  }, []);

  const value = useMemo(
    () => ({ ...state, open, close, setQuotedPost }),
    [close, open, setQuotedPost, state],
  );

  return <ComposerContext.Provider value={value}>{children}</ComposerContext.Provider>;
};

export const useComposer = (): ComposerContextValue => {
  const ctx = useContext(ComposerContext);
  if (!ctx) {
    throw new Error("useComposer must be used inside a ComposerProvider");
  }
  return ctx;
};
