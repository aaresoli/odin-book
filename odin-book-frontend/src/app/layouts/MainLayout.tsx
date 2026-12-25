import { Navigate, Outlet, useLocation } from "react-router-dom";
import LeftSidebar from "../../components/LeftSidebar";
import RightSidebar from "../../components/RightSidebar";
import MobileNav from "../../components/MobileNav";
import useKeyboardShortcuts from "../../hooks/useKeyboardShortcuts";
import GlobalComposer from "../../features/posts/components/GlobalComposer";

export default function MainLayout() {
  const location = useLocation();
  useKeyboardShortcuts();

  if (location.pathname === "/") {
    return <Navigate to="/home" replace />;
  }

  return (
    <>
      <a
        href="#main-content"
        className="sr-only fixed left-4 top-4 z-50 rounded-full bg-white px-4 py-2 font-semibold text-black focus:not-sr-only"
      >
        Skip to content
      </a>
      <div className="mx-auto flex min-h-screen w-full max-w-[1280px] bg-black text-white">
        <LeftSidebar />
        <main id="main-content" tabIndex={-1} className="min-w-0 flex-1 border-x border-white/10 bg-black pb-20 sm:max-w-[600px] sm:pb-0">
          <Outlet />
        </main>
        <RightSidebar />
      </div>
      <MobileNav />
      <GlobalComposer />
    </>
  );
}
