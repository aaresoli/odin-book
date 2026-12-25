import { NavLink, useLocation } from "react-router-dom";
import { Bell, Bookmark, Feather, Mail, Search, User } from "lucide-react";
import HomeSVG from "./HomeSVG";
import useAuth from "../features/auth/context/useAuth";
import { useComposer } from "../features/posts/context/ComposerContext";

const SIZE = 24;

interface NavIconProps {
  Icon: React.ComponentType<React.SVGProps<SVGSVGElement> & { size?: number | string }>;
  to: string;
  label: string;
}

const NavIcon = ({ Icon, to, label }: NavIconProps) => (
  <NavLink
    to={to}
    aria-label={label}
    className={({ isActive }) =>
      `flex min-h-11 min-w-11 flex-col items-center justify-center rounded-full text-xs ${
        isActive ? "text-white" : "text-gray-secondary"
      }`
    }
  >
    <Icon size={SIZE} />
  </NavLink>
);

export default function MobileNav() {
  const location = useLocation();
  const { user } = useAuth();
  const { open: openComposer } = useComposer();

  if (!user) return null;

  return (
    <nav aria-label="Primary" className="fixed inset-x-0 bottom-0 z-30 flex items-center justify-around border-t border-white/10 bg-black/90 pb-[calc(env(safe-area-inset-bottom)+0.5rem)] pt-2 backdrop-blur sm:hidden">
      <NavIcon Icon={HomeSVG} to="/home" label="Home" />
      <NavIcon Icon={Search} to="/explore" label="Explore" />
      <NavIcon Icon={Bell} to="/notifications" label="Notifications" />
      <NavIcon Icon={Mail} to="/messages" label="Messages" />
      <NavIcon Icon={Bookmark} to="/bookmarks" label="Bookmarks" />
      <NavIcon Icon={User} to={`/${user.handler}`} label="Profile" />
      {location.pathname !== "/home" && (
        <button
          type="button"
          aria-label="New post"
          className="fixed bottom-20 right-4 z-30 rounded-full bg-btn-blue p-3 text-white shadow-lg hover:bg-btn-blue/90"
          onClick={() => openComposer()}
        >
          <Feather size={20} />
        </button>
      )}
    </nav>
  );
}
