import type { RefObject } from "react";
import { Link } from "react-router-dom";
import * as Dialog from "@radix-ui/react-dialog";
import { Bookmark, Keyboard, LogOut, Settings, User, X } from "lucide-react";
import { AccountAvatar } from "./AccountAvatar";
import { LogoMark } from "./ui/Logo";
import useAuth from "../features/auth/context/useAuth";
import { formatHandle } from "../utils/formatJoinDate";

export interface AccountDrawerViewProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** The avatar button that opened the drawer (focus returns to it on close). */
  returnFocusRef: RefObject<HTMLButtonElement | null>;
  onOpenShortcuts?: () => void;
}

const drawerItemClass =
  "flex w-full items-center gap-4 rounded-xl px-3 py-3 text-lg font-bold text-fg transition-colors hover:bg-white/[0.08]";

/** The account drawer itself (Radix Dialog), loaded lazily by `AccountDrawer`. */
export default function AccountDrawerView({
  open,
  onOpenChange,
  returnFocusRef,
  onOpenShortcuts,
}: AccountDrawerViewProps) {
  const { user, logout } = useAuth();
  if (!user) return null;

  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-overlay bg-black/60 data-[state=closed]:animate-fade-out data-[state=open]:animate-fade-in" />
        <Dialog.Content
          aria-describedby={undefined}
          onCloseAutoFocus={(event) => {
            // No Radix trigger (the button lives in the entry bundle): return focus to it.
            event.preventDefault();
            returnFocusRef.current?.focus({ preventScroll: true });
          }}
          className="fixed inset-y-0 left-0 z-overlay flex w-[min(320px,86vw)] flex-col border-r border-border bg-black px-4 pb-[calc(1rem+var(--safe-bottom))] pt-[calc(1rem+var(--safe-top))] shadow-elevated outline-none data-[state=closed]:animate-drawer-out data-[state=open]:animate-drawer-in"
        >
          <div className="flex items-start justify-between">
            <AccountAvatar user={user} size={44} />
            <Dialog.Close
              aria-label="Close account menu"
              className="grid h-9 w-9 place-items-center rounded-full text-fg hover:bg-white/10"
            >
              <X size={20} aria-hidden="true" />
            </Dialog.Close>
          </div>
          <Dialog.Title className="mt-3 truncate text-lg font-bold leading-tight text-fg">{user.username}</Dialog.Title>
          <p className="truncate text-[15px] text-muted">{formatHandle(user.handler)}</p>

          <nav aria-label="Account" className="mt-6 flex flex-col gap-1">
            <Link to={`/${user.handler}`} className={drawerItemClass} onClick={() => onOpenChange(false)}>
              <User size={24} aria-hidden="true" /> Profile
            </Link>
            <Link to="/bookmarks" className={drawerItemClass} onClick={() => onOpenChange(false)}>
              <Bookmark size={24} aria-hidden="true" /> Bookmarks
            </Link>
            <Link to="/settings" className={drawerItemClass} onClick={() => onOpenChange(false)}>
              <Settings size={24} aria-hidden="true" /> Settings
            </Link>
            {onOpenShortcuts && (
              <button
                type="button"
                className={drawerItemClass}
                onClick={() => {
                  onOpenChange(false);
                  onOpenShortcuts();
                }}
              >
                <Keyboard size={24} aria-hidden="true" /> Keyboard shortcuts
              </button>
            )}
          </nav>

          <div className="mt-auto border-t border-border pt-3">
            <button type="button" className={drawerItemClass} onClick={logout}>
              <LogOut size={24} aria-hidden="true" /> Sign out
            </button>
            <div className="mt-4 flex items-center gap-2 px-3 text-sm text-muted">
              <LogoMark size={20} /> Odin Book
            </div>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
