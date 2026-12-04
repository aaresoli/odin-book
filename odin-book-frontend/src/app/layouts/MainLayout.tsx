import { lazy, Suspense } from "react";
import { Navigate, Outlet, useLocation } from "react-router-dom";
import MobileNav from "../../components/MobileNav";
import ShortcutsHelp from "../../components/ShortcutsHelp";
import Spinner from "../../components/Spinner";
import { LogoMark } from "../../components/ui/Logo";
import useKeyboardShortcuts from "../../hooks/useKeyboardShortcuts";
import GlobalComposer from "../../features/posts/components/GlobalComposer";
import { RIGHT_SIDEBAR_UP, SM_UP, useMediaQuery } from "../../hooks/useMediaQuery";

const LeftSidebar = lazy(() => import("../../components/LeftSidebar"));
const RightSidebar = lazy(() => import("../../components/RightSidebar"));

/**
 * App shell: skip link → [banner: LeftSidebar] [main#content] [aside: RightSidebar].
 * There is exactly one <main>; pages render <div>/<section> roots and their
 * own <h1> (visually hidden where the design has no visible title).
 *
 * Regions are rendered only at the widths that show them (phones get MobileNav, not the
 * sidebars), so a phone never renders, lays out or fetches data for hidden sidebars.
 */
export default function MainLayout() {
  const location = useLocation();
  const { helpOpen, openHelp, setHelpOpen } = useKeyboardShortcuts();
  const smUp = useMediaQuery(SM_UP);
  const showRightSidebar = useMediaQuery(RIGHT_SIDEBAR_UP);

  if (location.pathname === "/") {
    return <Navigate to="/home" replace />;
  }

  return (
    <>
      <a
        href="#content"
        className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-skip focus:rounded-full focus:bg-accent focus:px-4 focus:py-2 focus:font-semibold focus:text-accent-fg"
      >
        Skip to content
      </a>
      <div className="mx-auto flex min-h-[100dvh] w-full max-w-[1280px] justify-center bg-black text-fg">
        {smUp && (
          <Suspense fallback={<div aria-hidden="true" className="w-[88px] shrink-0 xl:w-[275px]" />}>
            <LeftSidebar onOpenShortcuts={openHelp} />
          </Suspense>
        )}
        <main
          id="content"
          tabIndex={-1}
          className="min-w-0 flex-1 overflow-x-clip border-border pb-[calc(3.5rem+var(--safe-bottom))] outline-none sm:max-w-[600px] sm:border-x sm:pb-0"
        >
          {location.pathname === "/home" && (
            <div className="flex h-12 items-center justify-center pt-[var(--safe-top)] sm:hidden">
              <LogoMark size={30} title="Odin Book" />
            </div>
          )}
          {/* A lazy page whose code is still loading: keep the layout, show a spinner. */}
          <Suspense fallback={<Spinner className="h-auto py-10" />}>
            <Outlet />
          </Suspense>
        </main>
        {showRightSidebar && (
          <Suspense fallback={<div aria-hidden="true" className="w-[300px] shrink-0 xl:w-[350px]" />}>
            <RightSidebar />
          </Suspense>
        )}
      </div>
      {!smUp && <MobileNav onOpenShortcuts={openHelp} />}
      <GlobalComposer />
      <ShortcutsHelp open={helpOpen} onOpenChange={setHelpOpen} />
    </>
  );
}
