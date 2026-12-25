import { lazy, type ComponentType } from "react";
import { matchRoutes, type Params } from "react-router-dom";
import type { ProfileTab } from "@shared/types";
import { feedQuery, postQuery, repliesQuery, userPostsQuery } from "../features/posts/api/postQueries";
import { profileQuery } from "../features/social/hooks/useUsersQuery";
import { getToken } from "../shared/api/tokenStorage";
import { appQueryClient } from "./queryClient";

/**
 * Lazy pages and the route "loaders": {@link prefetchRoute} preloads a page's code and starts its
 * main data request (never waited for; the page's own query picks up the in-flight request) on
 * intent (link press or hover) and on every navigation. Data only with a stored session (the API
 * authenticates the request itself, and a 401 ends the session as usual).
 */
type LazyPage = ComponentType & { preload: () => void };

const lazyPage = (load: () => Promise<{ default: ComponentType }>): LazyPage => {
  let loading: Promise<{ default: ComponentType }> | null = null;
  const start = () =>
    (loading ??= load().catch((error: unknown) => {
      loading = null; // a failed chunk can be retried
      throw error;
    }));
  const Page = lazy(start) as unknown as LazyPage;
  Page.preload = () => void start().catch(() => undefined);
  return Page;
};

export const Login = lazyPage(() => import("../pages/Login"));
export const Signup = lazyPage(() => import("../pages/Signup"));
export const Explore = lazyPage(() => import("../pages/Explore"));
export const Bookmarks = lazyPage(() => import("../pages/Bookmarks"));
export const Notifications = lazyPage(() => import("../pages/Notifications"));
export const Messages = lazyPage(() => import("../pages/Messages"));
export const Settings = lazyPage(() => import("../pages/Settings"));
export const HashtagFeed = lazyPage(() => import("../pages/HashtagFeed"));
export const PostView = lazyPage(() => import("../pages/PostView"));
export const FollowList = lazyPage(() => import("../pages/FollowList"));
export const NotFound = lazyPage(() => import("../pages/NotFound"));

interface PrefetchRoute {
  path: string;
  /** Page code to preload. */
  page?: LazyPage;
  /** Starts the page's data requests. */
  load?: (params: Params, url: URL) => Promise<unknown>;
}

const profileLoad =
  (tab: ProfileTab): PrefetchRoute["load"] =>
  (params) => {
    const handle = params.handler ?? "";
    return Promise.all([
      appQueryClient().prefetchQuery(profileQuery(handle)),
      appQueryClient().prefetchInfiniteQuery(userPostsQuery(handle, tab)),
    ]);
  };

const prefetchRoutes: PrefetchRoute[] = [
  { path: "/login", page: Login },
  { path: "/sign-up", page: Signup },
  {
    path: "/home",
    load: (_params, url) =>
      appQueryClient().prefetchInfiniteQuery(
        feedQuery(url.searchParams.get("feed") === "following" ? "following" : "for-you"),
      ),
  },
  { path: "/explore", page: Explore },
  { path: "/bookmarks", page: Bookmarks },
  { path: "/notifications", page: Notifications },
  { path: "/messages", page: Messages },
  { path: "/messages/:handle", page: Messages },
  { path: "/settings", page: Settings },
  { path: "/tag/:tag", page: HashtagFeed },
  {
    path: "/:handler/status/:postId",
    page: PostView,
    load: (params) => {
      const postId = params.postId ?? "";
      return Promise.all([
        appQueryClient().prefetchQuery(postQuery(postId)),
        appQueryClient().prefetchInfiniteQuery(repliesQuery(postId)),
      ]);
    },
  },
  { path: "/:handler/followers", page: FollowList },
  { path: "/:handler/following", page: FollowList },
  { path: "/:handler", load: profileLoad("posts") },
  { path: "/:handler/replies", load: profileLoad("replies") },
  { path: "/:handler/media", load: profileLoad("media") },
  { path: "/:handler/likes", load: profileLoad("likes") },
];

/**
 * Preloads the code and starts the data requests of the page at `href` (no-op for other
 * origins), so a page can be requested on intent — link press or hover — before the navigation.
 */
export const prefetchRoute = (href: string): void => {
  const url = new URL(href, window.location.origin);
  if (url.origin !== window.location.origin) return;
  for (const { route, params } of matchRoutes(prefetchRoutes, url.pathname) ?? []) {
    route.page?.preload();
    if (route.load && getToken()) {
      try {
        void route.load(params, url).catch(() => undefined);
      } catch {
        // A prefetch never matters for correctness.
      }
    }
  }
};
