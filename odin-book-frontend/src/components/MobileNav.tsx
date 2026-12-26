import { useRef, useState } from "react";
import { NavLink, useLocation } from "react-router-dom";
import { Bell, Feather, Home, Mail, Search, type LucideIcon } from "lucide-react";
import { AccountAvatar } from "./AccountAvatar";
import { accountDrawerModule } from "./ui/lazyModules";
import { useLazyModule } from "./ui/useLazyModule";
import useAuth from "../features/auth/context/useAuth";
import { useUnreadCounts } from "../features/notifications/hooks/useUnreadCounts";
import { UnreadBadge } from "../features/notifications/components/UnreadBadge";
import { unreadLabel } from "../features/notifications/unreadLabel";
import { useComposer } from "../features/posts/context/ComposerContext";
import { cn } from "../shared/lib/cn";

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

/**
 * Avatar button that opens a left drawer with account actions — the only
 * place phones can reach Profile, Bookmarks, shortcuts and Sign out. The drawer
 * (Radix Dialog) loads when the browser is idle, or on the first tap.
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
  const { user } = useAuth();
  const [open, setOpen] = useState(false);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const View = useLazyModule(accountDrawerModule, open);
  if (!user) return null;

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        aria-label="Account menu"
        aria-haspopup="dialog"
        aria-expanded={open}
        onClick={() => setOpen(true)}
        className={cn("grid place-items-center rounded-full p-1", triggerClassName)}
      >
        <AccountAvatar user={user} size={avatarSize} />
      </button>
      {View && (
        // eslint-disable-next-line react-hooks/static-components -- `View` is one stable component, read from a module store
        <View open={open} onOpenChange={setOpen} returnFocusRef={triggerRef} onOpenShortcuts={onOpenShortcuts} />
      )}
    </>
  );
};
