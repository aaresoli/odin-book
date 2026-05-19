import { lazy, Suspense, type ComponentType } from "react";
import {
  createBrowserRouter,
  createRoutesFromElements,
  Route,
} from "react-router-dom";
import Spinner from "../components/Spinner";
import RouteErrorPage from "./routes/RouteErrorPage";

const Login = lazy(() => import("../pages/Login"));
const SignUp = lazy(() => import("../pages/Signup"));
const AuthLayout = lazy(() => import("../components/AuthLayout"));
const ProtectedLayout = lazy(() => import("../components/ProtectedLayout"));
const Home = lazy(() => import("../pages/Home"));
const Profile = lazy(() => import("../pages/Profile"));
const Bookmarks = lazy(() => import("../pages/Bookmarks"));
const NotFound = lazy(() => import("../pages/NotFound"));
const PostView = lazy(() => import("../pages/PostView"));
const Explore = lazy(() => import("../pages/Explore"));
const Notifications = lazy(() => import("../pages/Notifications"));
const Messages = lazy(() => import("../pages/Messages"));
const HashtagFeed = lazy(() => import("../pages/HashtagFeed"));
const FollowList = lazy(() => import("../pages/FollowList"));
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

const router = createBrowserRouter(
  createRoutesFromElements(
    <Route errorElement={<RouteErrorPage />}>
      <Route element={renderLazy(AuthLayout)}>
        <Route path="/login" element={renderLazy(Login)} />
        <Route path="/sign-up" element={renderLazy(SignUp)} />
      </Route>

      <Route element={renderLazy(ProtectedLayout)}>
        <Route path="/" element={renderLazy(MainLayout)}>
          <Route path="home" element={renderLazy(Home)} />
          <Route path="explore" element={renderLazy(Explore)} />
          <Route path="profile" element={renderLazy(Profile)} />
          <Route path="bookmarks" element={renderLazy(Bookmarks)} />
          <Route path="notifications" element={renderLazy(Notifications)} />
          <Route path="messages" element={renderLazy(Messages)} />
          <Route path="tag/:tag" element={renderLazy(HashtagFeed)} />
          <Route
            path=":handler/status/:postId"
            element={renderLazy(PostView)}
          />
          <Route path=":handler/followers" element={renderLazy(FollowList)} />
          <Route path=":handler/following" element={renderLazy(FollowList)} />
          <Route path=":handler" element={renderLazy(Profile)} />
        </Route>
      </Route>

      <Route path="*" element={renderLazy(NotFound)} />
    </Route>,
  ),
);

export default router;
