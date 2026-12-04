import { Link, NavLink } from "react-router-dom";
import { LazyMenu } from "./ui/LazyMenu";
import {
  Bell,
  Bookmark,
  Feather,
  Home,
  Keyboard,
  LogOut,
  Mail,
  MoreHorizontal,
  Search,
  Settings,
  User,
  type LucideIcon,
} from "lucide-react";
import AvatarIcon from "./Avatar";
import { LogoMark } from "./ui/Logo";
import useAuth from "../features/auth/context/useAuth";
import { useUnreadCounts, useUnreadDocumentTitle } from "../features/notifications/hooks/useUnreadCounts";
import { UnreadBadge } from "../features/notifications/components/UnreadBadge";
import { unreadLabel } from "../features/notifications/unreadLabel";
import { useComposer } from "../features/posts/context/ComposerContext";
import { formatHandle } from "../utils/formatJoinDate";
import { cn } from "../shared/lib/cn";
import { avatarSources } from "../shared/lib/imageSources";

const ICON_SIZE = 26;

interface LeftSidebarProps {
  onOpenShortcuts?: () => void;
}

const menuItemClass =
  "flex cursor-pointer select-none items-center gap-3 rounded-lg px-3 py-2.5 text-[15px] font-semibold text-fg outline-none data-[highlighted]:bg-white/[0.08]";

export default function LeftSidebar({ onOpenShortcuts }: LeftSidebarProps) {
  const { logout, user } = useAuth();
  const { open: openComposer } = useComposer();
  const unread = useUnreadCounts();
  useUnreadDocumentTitle(unread.notifications + unread.messages);

  if (!user) return null;

  return (
    <header className="sticky top-0 hidden h-[100dvh] w-[88px] shrink-0 flex-col justify-between overflow-y-auto px-3 sm:flex xl:w-[275px] xl:px-4">
      <div className="flex flex-col items-center xl:items-stretch">
        <Link
          to="/home"
          aria-label="Odin Book home"
          title="Odin Book"
          className="mt-2 flex h-[52px] w-[52px] items-center justify-center gap-2.5 rounded-full transition-colors hover:bg-white/[0.08] xl:w-auto xl:justify-start xl:self-start xl:px-3"
        >
          <LogoMark size={34} />
          <span aria-hidden="true" className="hidden text-[22px] font-extrabold tracking-[-0.04em] text-fg xl:inline">
            Odin Book
          </span>
        </Link>

        <nav aria-label="Primary" className="mt-1 flex w-full flex-col items-center gap-0.5 xl:items-stretch">
          <SidebarLink to="/home" Icon={Home} label="Home" />
          <SidebarLink to="/explore" Icon={Search} label="Explore" />
          <SidebarLink to="/notifications" Icon={Bell} label="Notifications" unread={unread.notifications} />
          <SidebarLink to="/messages" Icon={Mail} label="Messages" unread={unread.messages} />
          <SidebarLink to="/bookmarks" Icon={Bookmark} label="Bookmarks" />
          <SidebarLink to={`/${user.handler}`} Icon={User} label="Profile" end />
          <SidebarLink to="/settings" Icon={Settings} label="Settings" />
        </nav>

        <button
          type="button"
          onClick={() => openComposer()}
          className="mt-4 hidden h-[52px] w-full rounded-full bg-accent text-[17px] font-bold text-accent-fg shadow-[0_0_0_1px_rgb(var(--color-accent)/0.2)] transition-colors hover:bg-accent/90 xl:block"
        >
          Post
        </button>
        <button
          type="button"
          onClick={() => openComposer()}
          aria-label="New post"
          title="New post"
          className="mt-4 grid h-[52px] w-[52px] place-items-center rounded-full bg-accent text-accent-fg transition-colors hover:bg-accent/90 xl:hidden"
        >
          <Feather size={22} aria-hidden="true" />
        </button>
      </div>

      <LazyMenu
        contentProps={{
          side: "top",
          align: "start",
          sideOffset: 8,
          className:
            "z-overlay min-w-[260px] rounded-2xl border border-border bg-black p-1.5 shadow-elevated data-[state=open]:animate-fade-in",
        }}
        trigger={
          <button
            type="button"
            title="Account"
            className="mb-3 mt-4 flex w-full items-center justify-center gap-3 rounded-full p-2 text-left transition-colors hover:bg-white/[0.08] data-[state=open]:bg-white/[0.08] xl:justify-start xl:p-3"
          >
            {user.avatar ? (
              <img
                {...avatarSources(user.avatar, 40)}
                alt=""
                loading="lazy"
                decoding="async"
                className="h-10 w-10 shrink-0 rounded-full object-cover"
              />
            ) : (
              <AvatarIcon size={40} />
            )}
            <span className="sr-only">Account menu, </span>
            <span className="sr-only min-w-0 flex-1 flex-col leading-tight xl:not-sr-only xl:flex">
              <span className="truncate text-[15px] font-bold text-fg">{user.username}</span>{" "}
              <span className="truncate text-[15px] text-muted">{formatHandle(user.handler)}</span>
            </span>
            <MoreHorizontal size={18} aria-hidden="true" className="hidden shrink-0 text-fg xl:block" />
          </button>
        }
      >
        {(DropdownMenu) => (
          <>
            <DropdownMenu.Item asChild className={menuItemClass}>
              <Link to={`/${user.handler}`}>
                <User size={18} aria-hidden="true" /> Profile
              </Link>
            </DropdownMenu.Item>
            {onOpenShortcuts && (
              <DropdownMenu.Item className={menuItemClass} onSelect={onOpenShortcuts}>
                <Keyboard size={18} aria-hidden="true" /> Keyboard shortcuts
              </DropdownMenu.Item>
            )}
            <DropdownMenu.Separator className="my-1 h-px bg-border" />
            <DropdownMenu.Item className={menuItemClass} onSelect={logout}>
              <LogOut size={18} aria-hidden="true" /> Sign out {formatHandle(user.handler)}
            </DropdownMenu.Item>
          </>
        )}
      </LazyMenu>
    </header>
  );
}

interface SidebarLinkProps {
  to: string;
  Icon: LucideIcon;
  label: string;
  /** Unread count shown as a badge and spoken after the label. */
  unread?: number;
  end?: boolean;
}

const SidebarLink = ({ to, Icon, label, unread, end }: SidebarLinkProps) => (
  <NavLink
    to={to}
    end={end}
    title={label}
    className={({ isActive }) =>
      cn(
        "group flex h-[52px] w-[52px] items-center justify-center gap-4 rounded-full text-xl transition-colors hover:bg-white/[0.08] xl:w-auto xl:justify-start xl:self-start xl:px-3 xl:pr-6",
        isActive ? "font-bold text-fg" : "text-fg/90",
      )
    }
  >
    {({ isActive }) => (
      <>
        <span className="relative">
          <Icon size={ICON_SIZE} strokeWidth={isActive ? 2.6 : 1.9} aria-hidden="true" />
          <UnreadBadge count={unread ?? 0} />
        </span>
        <span className="sr-only xl:not-sr-only">{label}</span>
        {Boolean(unread) && <span className="sr-only">{unreadLabel(unread ?? 0)}</span>}
      </>
    )}
  </NavLink>
);
