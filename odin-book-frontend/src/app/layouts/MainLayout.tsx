import { Navigate, Outlet, useLocation } from "react-router-dom";
import LeftSidebar from "../../components/LeftSidebar";
import RightSidebar from "../../components/RightSidebar";
import MobileNav from "../../components/MobileNav";
import useRealtimeEvents from "../../hooks/useRealtimeEvents";
import useKeyboardShortcuts from "../../hooks/useKeyboardShortcuts";
import GlobalComposer from "../../features/posts/components/GlobalComposer";

export default function MainLayout() {
  const location = useLocation();
  useRealtimeEvents();
  useKeyboardShortcuts();

  if (location.pathname === "/") {
    return <Navigate to="/home" replace />;
  }

  return (
    <>
      <main className="mx-auto flex min-h-screen w-full max-w-[1280px] bg-black text-white">
        <LeftSidebar />
        <section className="min-w-0 flex-1 border-x border-white/10 bg-black pb-20 sm:max-w-[600px] sm:pb-0">
          <Outlet />
        </section>
        <RightSidebar />
      </main>
      <MobileNav />
      <GlobalComposer />
    </>
  );
}
