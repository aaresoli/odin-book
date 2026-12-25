import { Link, NavLink } from "react-router-dom";
import {
  Bell,
  Bookmark,
  LogOut,
  Mail,
  Search,
  User,
  Feather,
} from "lucide-react";
import HomeSVG from "./HomeSVG";
import AvatarIcon from "./Avatar";
import useAuth from "../features/auth/context/useAuth";
import useNotificationsQuery from "../features/notifications/hooks/useNotificationsQuery";
import { useComposer } from "../features/posts/context/ComposerContext";
import { formatHandle } from "../utils/formatJoinDate";

const SIZE = 26;

export default function LeftSidebar() {
  const { logout, user } = useAuth();
  const { open: openComposer } = useComposer();
  const { data } = useNotificationsQuery(user?.id ?? "", {
    refetchOnWindowFocus: true,
  });

  if (!user) return null;

  const hasUnread = data?.allRead === false;

  return (
    <aside className="sticky top-0 hidden h-screen w-[88px] shrink-0 flex-col justify-between border-r border-white/10 bg-black px-3 sm:flex xl:w-[275px] xl:px-6">
      <nav className="flex flex-col items-center gap-1 pt-2 xl:items-start">
        <Link to="/home" className="flex items-center gap-3 rounded-full p-3 hover:bg-white/5">
          <img src="/logo.svg" alt="Odin Book" className="h-7 w-auto" />
          <span className="hidden text-sm font-bold tracking-[0.18em] text-white xl:inline">ODIN BOOK</span>
        </Link>
        <SidebarLink to="/home" Icon={HomeSVG} label="Home" />
        <SidebarLink to="/explore" Icon={Search} label="Explore" />
        <SidebarLink
          to="/notifications"
          Icon={Bell}
          label="Notifications"
          unread={hasUnread}
        />
        <SidebarLink to="/messages" Icon={Mail} label="Messages" />
        <SidebarLink to="/bookmarks" Icon={Bookmark} label="Bookmarks" />
        <SidebarLink to={`/${user.handler}`} Icon={User} label="Profile" />
        <button
          type="button"
          aria-label="Sign out"
          onClick={logout}
          className="mt-1 flex w-full items-center gap-4 rounded-full px-3 py-3 text-lg text-second-gray transition-colors hover:bg-white/5"
        >
          <LogOut size={SIZE} />
          <span className="hidden xl:inline">Sign out</span>
        </button>
        <button
          type="button"
          onClick={() => openComposer()}
          className="mt-2 hidden h-12 w-full rounded-full bg-white text-lg font-bold text-black transition-colors hover:bg-white/90 xl:block"
        >
          Post
        </button>
        <button
          type="button"
          onClick={() => openComposer()}
          aria-label="New post"
          className="mt-2 flex h-12 w-12 items-center justify-center rounded-full bg-white text-black transition-colors hover:bg-white/90 xl:hidden"
        >
          <Feather size={20} />
        </button>
      </nav>

      <Link
        to={`/${user.handler}`}
        className="mb-4 flex w-full items-center gap-2 rounded-full p-3 transition-colors hover:bg-white/5"
      >
        {user.avatar ? (
          <img
            src={user.avatar}
            alt={user.username}
            loading="lazy"
            decoding="async"
            className="h-10 w-10 rounded-full object-cover"
          />
        ) : (
          <AvatarIcon size={40} />
        )}
        <div className="hidden min-w-0 flex-col leading-tight xl:flex">
          <span className="truncate text-sm font-bold">{user.username}</span>
          <span className="truncate text-sm text-gray-secondary">
            {formatHandle(user.handler)}
          </span>
        </div>
      </Link>
    </aside>
  );
}

interface SidebarLinkProps {
  to: string;
  Icon: React.ComponentType<React.SVGProps<SVGSVGElement> & { size?: number | string }>;
  label: string;
  unread?: boolean;
}

const SidebarLink = ({ to, Icon, label, unread }: SidebarLinkProps) => (
  <NavLink
    to={to}
    aria-label={label}
    className={({ isActive }) =>
      `relative flex w-full items-center gap-4 rounded-full px-3 py-3 text-lg transition-colors hover:bg-white/5 ${
        isActive ? "font-bold text-white" : "text-second-gray"
      }`
    }
  >
    <Icon size={SIZE} />
    <span className="hidden xl:inline">{label}</span>
    {unread && (
      <span
        aria-label="Unread"
        className="absolute left-7 top-2 h-2.5 w-2.5 rounded-full bg-btn-blue"
      />
    )}
  </NavLink>
);
