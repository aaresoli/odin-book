/* eslint-disable react-refresh/only-export-components -- provider + hooks belong together */
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
  type RefObject,
} from "react";
import { ConfirmDialog } from "../../../components/ui/ConfirmDialog";
import { useLatest } from "../../../hooks/useLatest";
import { useBlockMutation } from "../hooks/useSafetyMutation";

export interface BlockRequest {
  user: { id: string; handler: string };
  /** The control that asked; gets focus back when the dialog closes. */
  triggerRef: RefObject<HTMLElement | null>;
  /** The control disappears with the blocked user's posts: after blocking, focus moves to the page. */
  triggerGoesAway?: boolean;
}

type BlockedListener = (userId: string) => void;

interface BlockDialogActions {
  confirmBlock: (request: BlockRequest) => void;
  subscribe: (listener: BlockedListener) => () => void;
}

const BlockDialogContext = createContext<BlockDialogActions | null>(null);

/**
 * The one "Block @handle?" dialog. It lives in the layout, not next to the menu that opens it:
 * blocking someone unmounts their post cards, which would take the dialog (and the focus) with them.
 */
export const BlockDialogProvider = ({ children }: { children: ReactNode }) => {
  // Kept after closing, so the title doesn't change during the exit animation.
  const [user, setUser] = useState<BlockRequest["user"] | null>(null);
  const [open, setOpen] = useState(false);
  const requestRef = useRef<BlockRequest | null>(null);
  const returnFocusRef = useRef<HTMLElement | null>(null);
  const listenersRef = useRef(new Set<BlockedListener>());
  const blockMutation = useBlockMutation();

  const confirmBlock = useCallback((request: BlockRequest) => {
    requestRef.current = request;
    returnFocusRef.current = request.triggerRef.current;
    setUser(request.user);
    setOpen(true);
  }, []);

  const subscribe = useCallback((listener: BlockedListener) => {
    const listeners = listenersRef.current;
    listeners.add(listener);
    return () => void listeners.delete(listener);
  }, []);

  const actions = useMemo(() => ({ confirmBlock, subscribe }), [confirmBlock, subscribe]);

  const block = () => {
    if (!user) return;
    blockMutation.mutate(
      { userId: user.id, handler: user.handler, blocking: true },
      {
        onSuccess: () => {
          if (requestRef.current?.triggerGoesAway) returnFocusRef.current = document.getElementById("content");
          listenersRef.current.forEach((listener) => listener(user.id));
        },
        onSettled: () => setOpen(false),
      },
    );
  };

  return (
    <BlockDialogContext.Provider value={actions}>
      {children}
      <ConfirmDialog
        open={open}
        onOpenChange={(next) => {
          if (!blockMutation.isPending) setOpen(next);
        }}
        title={`Block @${user?.handler ?? ""}?`}
        description="They won't be able to follow you, message you or see your posts, and you won't see theirs. Any follows between you are removed."
        confirmLabel="Block"
        tone="danger"
        loading={blockMutation.isPending}
        onConfirm={block}
        returnFocusRef={returnFocusRef}
      />
    </BlockDialogContext.Provider>
  );
};

const useBlockDialog = (): BlockDialogActions => {
  const actions = useContext(BlockDialogContext);
  if (!actions) throw new Error("The block dialog must be used inside a BlockDialogProvider");
  return actions;
};

/** Opens the block confirmation (stable function). */
export const useConfirmBlock = () => useBlockDialog().confirmBlock;

/** Calls `onBlocked` once `userId` was blocked through the dialog, wherever on the page it was opened. */
export const useOnUserBlocked = (userId: string | undefined, onBlocked: () => void): void => {
  const { subscribe } = useBlockDialog();
  const onBlockedRef = useLatest(onBlocked);
  useEffect(
    () =>
      subscribe((blockedId) => {
        if (blockedId === userId) onBlockedRef.current();
      }),
    [onBlockedRef, subscribe, userId],
  );
};
