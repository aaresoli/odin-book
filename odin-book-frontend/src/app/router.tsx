import { Suspense, useLayoutEffect } from "react";
import { BrowserRouter, Route, Routes, useLocation } from "react-router-dom";
import BootScreen from "../components/BootScreen";
import RequireAuth from "../features/auth/components/RequireAuth";
import RedirectIfAuthenticated from "../features/auth/components/RedirectIfAuthenticated";
import Home from "../pages/Home";
import Profile, { OwnProfileRedirect } from "../pages/Profile";
import MainLayout from "./layouts/MainLayout";
import {
  Bookmarks,
  Explore,
  FollowList,
  HashtagFeed,
  Login,
  Messages,
  NotFound,
  Notifications,
  PostView,
  prefetchRoute,
  Settings,
  Signup,
} from "./routePrefetch";
import { RouteErrorBoundary } from "./routes/RouteErrorBoundary";
import { ScrollRestoration } from "./routes/ScrollRestoration";

/** Runs {@link prefetchRoute} for every location, before the page's own effects. */
const NavigationPrefetch = () => {
  const { pathname, search } = useLocation();
  useLayoutEffect(() => prefetchRoute(pathname + search), [pathname, search]);
  return null;
};

/**
 * Routing (declarative React Router: half the code of its data router, and no router
 * bootstrapping on the critical path).
 *
 * The signed-in shell (auth guard, layout) and the most visited pages (home timeline, profiles)
 * are part of the entry bundle: Vite preloads it in parallel with the entry script, so these
 * pages need no second round of downloads. Other pages are lazy (`routePrefetch.ts`): `boot.ts`
 * preloads the code of the page being opened, and later ones load on intent and on navigation.
 */
const AppRoutes = () => (
  <Routes>
    <Route element={<RedirectIfAuthenticated />}>
      <Route path="/login" element={<Login />} />
      <Route path="/sign-up" element={<Signup />} />
    </Route>
    <Route element={<RequireAuth />}>
      <Route path="/" element={<MainLayout />}>
        <Route path="home" element={<Home />} />
        <Route path="explore" element={<Explore />} />
        <Route path="profile" element={<OwnProfileRedirect />} />
        <Route path="bookmarks" element={<Bookmarks />} />
        <Route path="notifications" element={<Notifications />} />
        <Route path="messages" element={<Messages />} />
        <Route path="messages/:handle" element={<Messages />} />
        <Route path="settings" element={<Settings />} />
        <Route path="tag/:tag" element={<HashtagFeed />} />
        <Route path=":handler/status/:postId" element={<PostView />} />
        <Route path=":handler/followers" element={<FollowList />} />
        <Route path=":handler/following" element={<FollowList />} />
        <Route path=":handler" element={<Profile />} />
        <Route path=":handler/replies" element={<Profile />} />
        <Route path=":handler/media" element={<Profile />} />
        <Route path=":handler/likes" element={<Profile />} />
      </Route>
    </Route>
    <Route path="*" element={<NotFound />} />
  </Routes>
);

/** The app's router: scroll restoration (FE-21), navigation prefetch and the route error page. */
export function AppRouter() {
  return (
    <BrowserRouter>
      <RouteErrorBoundary>
        <ScrollRestoration />
        <NavigationPrefetch />
        {/* Signed-in pages suspend inside MainLayout (which keeps the layout on screen). */}
        <Suspense fallback={<BootScreen />}>
          <AppRoutes />
        </Suspense>
      </RouteErrorBoundary>
    </BrowserRouter>
  );
}
