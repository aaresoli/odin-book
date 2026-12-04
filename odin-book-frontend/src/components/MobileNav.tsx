import { useState } from "react";
import { Link, NavLink, useLocation } from "react-router-dom";
import * as Dialog from "@radix-ui/react-dialog";
import {
  Bell,
  Bookmark,
  Feather,
  Home,
  Keyboard,
  LogOut,
  Mail,
  Search,
  Settings,
  User,
  X,
  type LucideIcon,
} from "lucide-react";
import AvatarIcon from "./Avatar";
import { LogoMark } from "./ui/Logo";
import useAuth from "../features/auth/context/useAuth";
import { useUnreadCounts } from "../features/notifications/hooks/useUnreadCounts";
import { UnreadBadge } from "../features/notifications/components/UnreadBadge";
import { unreadLabel } from "../features/notifications/unreadLabel";
import { useComposer } from "../features/posts/context/ComposerContext";
import { formatHandle } from "../utils/formatJoinDate";
import { cn } from "../shared/lib/cn";
import { avatarSources } from "../shared/lib/imageSources";

interface TabProps {
  Icon: LucideIcon;
  to: string;
  label: string;
  /** Unread count: badge + spoken suffix. */
  unread?: number;
}

const Tab = ({ Icon, to, label, unread }: TabProps) => (
  <NavLink
    to={to}
    className={({ isActive }) => cn("grid h-14 flex-1 place-items-center", isActive ? "text-fg" : "text-muted")}
  >
    {({ isActive }) => (
      <>
        <span className="relative">
          <Icon size={26} strokeWidth={isActive ? 2.6 : 1.9} aria-hidden="true" />
          <UnreadBadge count={unread ?? 0} />
        </span>
        <span className="sr-only">
          {label}
          {unreadLabel(unread ?? 0)}
        </span>
      </>
    )}
  </NavLink>
);

/** Routes that already have an inline composer or need the corner free. */
const hidesFab = (pathname: string) =>
  pathname === "/home" || pathname.startsWith("/messages") || /\/status\//.test(pathname);

interface MobileNavProps {
  onOpenShortcuts?: () => void;
}

/** Bottom tab bar + account drawer for phones (< 640px). */
export default function MobileNav({ onOpenShortcuts }: MobileNavProps) {
  const location = useLocation();
  const { user } = useAuth();
  const { open: openComposer } = useComposer();
  const unread = useUnreadCounts();

  if (!user) return null;

  return (
    <>
      {!hidesFab(location.pathname) && (
        <button
          type="button"
          aria-label="New post"
          className="fixed bottom-[calc(4.5rem+var(--safe-bottom))] right-4 z-30 grid h-14 w-14 place-items-center rounded-full bg-accent text-accent-fg shadow-elevated transition-colors hover:bg-accent/90 sm:hidden"
          onClick={() => openComposer()}
        >
          <Feather size={22} aria-hidden="true" />
        </button>
      )}
      <nav
        aria-label="Primary"
        className="fixed inset-x-0 bottom-0 z-30 flex items-stretch border-t border-border bg-black/90 pb-[var(--safe-bottom)] backdrop-blur-md sm:hidden"
      >
        <Tab Icon={Home} to="/home" label="Home" />
        <Tab Icon={Search} to="/explore" label="Explore" />
        <Tab Icon={Bell} to="/notifications" label="Notifications" unread={unread.notifications} />
        <Tab Icon={Mail} to="/messages" label="Messages" unread={unread.messages} />
        <div className="grid h-14 flex-1 place-items-center">
          <AccountDrawer onOpenShortcuts={onOpenShortcuts} />
        </div>
      </nav>
    </>
  );
}

const drawerItemClass =
  "flex w-full items-center gap-4 rounded-xl px-3 py-3 text-lg font-bold text-fg transition-colors hover:bg-white/[0.08]";

/**
 * Avatar button that opens a left drawer with account actions — the only
 * place phones can reach Profile, Bookmarks, shortcuts and Sign out.
 */
export const AccountDrawer = ({
  onOpenShortcuts,
  triggerClassName,
  avatarSize = 30,
}: {
  onOpenShortcuts?: () => void;
  triggerClassName?: string;
  avatarSize?: number;
}) => {
  const { user, logout } = useAuth();
  const [open, setOpen] = useState(false);
  if (!user) return null;

  const avatar = (size: number) =>
    user.avatar ? (
      <img
        {...avatarSources(user.avatar, size)}
        alt=""
        decoding="async"
        className="shrink-0 rounded-full object-cover"
        style={{ width: size, height: size }}
      />
    ) : (
      <AvatarIcon size={size} />
    );

  return (
    <Dialog.Root open={open} onOpenChange={setOpen}>
      <Dialog.Trigger
        aria-label="Account menu"
        className={cn("grid place-items-center rounded-full p-1", triggerClassName)}
      >
        {avatar(avatarSize)}
      </Dialog.Trigger>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-overlay bg-black/60 data-[state=closed]:animate-fade-out data-[state=open]:animate-fade-in" />
        <Dialog.Content
          aria-describedby={undefined}
          className="fixed inset-y-0 left-0 z-overlay flex w-[min(320px,86vw)] flex-col border-r border-border bg-black px-4 pb-[calc(1rem+var(--safe-bottom))] pt-[calc(1rem+var(--safe-top))] shadow-elevated outline-none data-[state=closed]:animate-drawer-out data-[state=open]:animate-drawer-in"
        >
          <div className="flex items-start justify-between">
            {avatar(44)}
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
            <Link to={`/${user.handler}`} className={drawerItemClass} onClick={() => setOpen(false)}>
              <User size={24} aria-hidden="true" /> Profile
            </Link>
            <Link to="/bookmarks" className={drawerItemClass} onClick={() => setOpen(false)}>
              <Bookmark size={24} aria-hidden="true" /> Bookmarks
            </Link>
            <Link to="/settings" className={drawerItemClass} onClick={() => setOpen(false)}>
              <Settings size={24} aria-hidden="true" /> Settings
            </Link>
            {onOpenShortcuts && (
              <button
                type="button"
                className={drawerItemClass}
                onClick={() => {
                  setOpen(false);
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
};
