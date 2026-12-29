import { Suspense } from "react";
import { Navigate, Outlet, useLocation } from "react-router-dom";
import LeftSidebar from "../../components/LeftSidebar";
import RightSidebar from "../../components/RightSidebar";
import MobileNav from "../../components/MobileNav";
import ShortcutsHelp from "../../components/ShortcutsHelp";
import Spinner from "../../components/Spinner";
import { LogoMark } from "../../components/ui/Logo";
import useKeyboardShortcuts from "../../hooks/useKeyboardShortcuts";
import { BlockDialogProvider } from "../../features/social/context/BlockDialogContext";
import GlobalComposer from "../../features/posts/components/GlobalComposer";
import { cn } from "../../shared/lib/cn";
import { RIGHT_SIDEBAR_UP, SM_UP, TWO_PANE_UP, useMediaQuery } from "../../hooks/useMediaQuery";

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
  const rightSidebarFits = useMediaQuery(RIGHT_SIDEBAR_UP);
  // Two-pane Messages takes the width of the column and the right sidebar together.
  const twoPane = useMediaQuery(TWO_PANE_UP) && /^\/messages(\/|$)/i.test(location.pathname);

  if (location.pathname === "/") {
    return <Navigate to="/home" replace />;
  }

  return (
    <BlockDialogProvider>
      <a
        href="#content"
        className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-skip focus:rounded-full focus:bg-accent focus:px-4 focus:py-2 focus:font-semibold focus:text-accent-fg"
      >
        Skip to content
      </a>
      <div className="mx-auto flex min-h-dvh w-full max-w-[1280px] justify-center bg-bg text-fg">
        {smUp && <LeftSidebar onOpenShortcuts={openHelp} />}
        <main
          id="content"
          tabIndex={-1}
          className={cn(
            "min-w-0 flex-1 overflow-x-clip border-border pb-[calc(3.5rem+var(--safe-bottom))] outline-hidden sm:border-x sm:pb-0",
            twoPane ? "max-w-[900px] xl:max-w-[950px]" : "sm:max-w-[600px]",
          )}
        >
          {location.pathname === "/home" && (
            <div className="flex h-12 items-center justify-center pt-(--safe-top) sm:hidden">
              <LogoMark size={30} title="Odin Book" />
            </div>
          )}
          {/* A lazy page whose code is still loading: keep the layout, show a spinner. */}
          <Suspense fallback={<Spinner className="h-auto py-10" />}>
            <Outlet />
          </Suspense>
        </main>
        {rightSidebarFits && !twoPane && <RightSidebar />}
      </div>
      {!smUp && <MobileNav onOpenShortcuts={openHelp} />}
      <GlobalComposer />
      <ShortcutsHelp open={helpOpen} onOpenChange={setHelpOpen} />
    </BlockDialogProvider>
  );
}
