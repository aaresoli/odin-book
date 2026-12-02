import { lazy, Suspense, type ComponentType } from "react";
import {
  createBrowserRouter,
  createRoutesFromElements,
  Outlet,
  Route,
  ScrollRestoration,
} from "react-router-dom";
import Spinner from "../components/Spinner";
import RouteErrorPage from "./routes/RouteErrorPage";

const Login = lazy(() => import("../pages/Login"));
const SignUp = lazy(() => import("../pages/Signup"));
const RedirectIfAuthenticated = lazy(() => import("../features/auth/components/RedirectIfAuthenticated"));
const RequireAuth = lazy(() => import("../features/auth/components/RequireAuth"));
const Home = lazy(() => import("../pages/Home"));
const Profile = lazy(() => import("../pages/Profile"));
const OwnProfileRedirect = lazy(() =>
  import("../pages/Profile").then((module) => ({ default: module.OwnProfileRedirect })),
);
const Bookmarks = lazy(() => import("../pages/Bookmarks"));
const NotFound = lazy(() => import("../pages/NotFound"));
const PostView = lazy(() => import("../pages/PostView"));
const Explore = lazy(() => import("../pages/Explore"));
const Notifications = lazy(() => import("../pages/Notifications"));
const Messages = lazy(() => import("../pages/Messages"));
const HashtagFeed = lazy(() => import("../pages/HashtagFeed"));
const FollowList = lazy(() => import("../pages/FollowList"));
const Settings = lazy(() => import("../pages/Settings"));
const MainLayout = lazy(() => import("./layouts/MainLayout"));

const renderLazy = (Component: ComponentType) => (
  <Suspense
    fallback={
      <div className="flex min-h-screen items-center justify-center bg-black">
        <Spinner />
      </div>
    }
  >
    <Component />
  </Suspense>
);

/** Root layout: restores scroll on back/forward, starts new pages at the top (FE-21). */
const RootLayout = () => (
  <>
    <ScrollRestoration />
    <Outlet />
  </>
);

const router = createBrowserRouter(
  createRoutesFromElements(
    <Route element={<RootLayout />} errorElement={<RouteErrorPage />}>
      <Route element={renderLazy(RedirectIfAuthenticated)}>
        <Route path="/login" element={renderLazy(Login)} />
        <Route path="/sign-up" element={renderLazy(SignUp)} />
      </Route>

      <Route element={renderLazy(RequireAuth)}>
        <Route path="/" element={renderLazy(MainLayout)}>
          <Route path="home" element={renderLazy(Home)} />
          <Route path="explore" element={renderLazy(Explore)} />
          <Route path="profile" element={renderLazy(OwnProfileRedirect)} />
          <Route path="bookmarks" element={renderLazy(Bookmarks)} />
          <Route path="notifications" element={renderLazy(Notifications)} />
          <Route path="messages" element={renderLazy(Messages)} />
          <Route path="messages/:handle" element={renderLazy(Messages)} />
          <Route path="settings" element={renderLazy(Settings)} />
          <Route path="tag/:tag" element={renderLazy(HashtagFeed)} />
          <Route
            path=":handler/status/:postId"
            element={renderLazy(PostView)}
          />
          <Route path=":handler/followers" element={renderLazy(FollowList)} />
          <Route path=":handler/following" element={renderLazy(FollowList)} />
          <Route path=":handler" element={renderLazy(Profile)} />
          <Route path=":handler/replies" element={renderLazy(Profile)} />
          <Route path=":handler/media" element={renderLazy(Profile)} />
          <Route path=":handler/likes" element={renderLazy(Profile)} />
        </Route>
      </Route>

      <Route path="*" element={renderLazy(NotFound)} />
    </Route>,
  ),
);

export default router;
