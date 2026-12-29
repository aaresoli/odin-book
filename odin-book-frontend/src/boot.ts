/**
 * Boot prefetch: a tiny separate entry (no imports) that starts the first API requests the
 * moment the HTML arrives, while the main bundle is still downloading and parsing. `apiFetch`
 * adopts these responses instead of sending the same request again (`shared/api/bootPrefetch.ts`).
 *
 * Only plain GETs the app is about to make on this URL with the stored token: the session (`me`),
 * the unread badges and the current page's main data. Everything else loads as usual.
 *
 * It also preloads the current page's code when that page is lazy (a separate chunk the app would
 * only request once its own bundle has run), from the chunk map the build inlines in index.html.
 */
import type { BootEntry } from "./shared/api/bootPrefetch";

const RESERVED = new Set([
  "",
  "home",
  "explore",
  "profile",
  "bookmarks",
  "notifications",
  "messages",
  "settings",
  "tag",
  "login",
  "sign-up",
]);
const PROFILE_TABS = new Set(["replies", "media", "likes"]);

const pageRequests = ({ pathname, search }: Location): string[] => {
  // The signed-in root redirects to /home with the default feed.
  if (pathname === "/") return ["/api/post?feedType=for-you"];
  const segments = pathname.split("/").filter(Boolean).map(decodeURIComponent);
  const [first = "", second, third] = segments;
  const enc = encodeURIComponent;
  if (first === "home" && segments.length === 1) {
    const feed = new URLSearchParams(search).get("feed") === "following" ? "following" : "for-you";
    return [`/api/post?feedType=${feed}`];
  }
  if (segments.length === 1) {
    // Pages whose first request does not depend on the URL (a search on Bookmarks does).
    if (first === "notifications") return ["/api/user/notifications"];
    if (first === "messages") return ["/api/messages/conversations"];
    if (first === "bookmarks" && !search) return ["/api/post/bookmarks"];
  }
  // A conversation shows the list next to it on wide screens (TWO_PANE_UP in hooks/useMediaQuery.ts).
  if (first === "messages" && segments.length === 2 && matchMedia("(min-width: 1000px)").matches) {
    return ["/api/messages/conversations"];
  }
  if (RESERVED.has(first)) return [];
  if (second === "status" && third && segments.length === 3) {
    return [`/api/post/${enc(third)}`, `/api/post/${enc(third)}/replies`];
  }
  if (segments.length === 1 || (segments.length === 2 && PROFILE_TABS.has(second))) {
    return [`/api/user/${enc(first)}`, `/api/post/user/${enc(first)}?tab=${second ?? "posts"}`];
  }
  return [];
};

/** The lazy page (see `app/routePrefetch.ts`) the app renders for this URL, if any. */
const routePage = ({ pathname }: Location, signedIn: boolean): string | null => {
  const segments = pathname.split("/").filter(Boolean).map(decodeURIComponent);
  const [first = "", second] = segments;
  if (!signedIn) {
    if (segments.length !== 1) return null;
    return first === "login" ? "Login" : first === "sign-up" ? "Signup" : null;
  }
  if (segments.length === 1) {
    const pages: Record<string, string> = {
      notifications: "Notifications",
      messages: "Messages",
      bookmarks: "Bookmarks",
      explore: "Explore",
      settings: "Settings",
    };
    return pages[first] ?? null;
  }
  if (segments.length === 3 && !RESERVED.has(first) && second === "status") return "PostView";
  if (segments.length !== 2) return null;
  if (first === "messages") return "Messages";
  if (first === "tag") return "HashtagFeed";
  if (!RESERVED.has(first) && (second === "followers" || second === "following")) return "FollowList";
  return null;
};

const preloadPage = (signedIn: boolean) => {
  const page = routePage(window.location, signedIn);
  if (!page) return;
  const map = document.getElementById("odin-page-chunks");
  if (!map && document.readyState === "loading") {
    // This async script ran before the parser reached the map (end of <head>).
    document.addEventListener("DOMContentLoaded", () => preloadPage(signedIn), { once: true });
    return;
  }
  const data = map?.textContent;
  if (!data) return;
  for (const href of (JSON.parse(data) as Record<string, string[] | undefined>)[page] ?? []) {
    const link = document.createElement("link");
    link.rel = "modulepreload";
    link.crossOrigin = "";
    link.href = href;
    document.head.appendChild(link);
  }
};

const start = () => {
  let token: string | null = null;
  try {
    token = localStorage.getItem(import.meta.env.VITE_TOKEN);
  } catch {
    return;
  }
  preloadPage(Boolean(token));
  if (!token) return;
  const base = (import.meta.env.VITE_API_URL || "").replace(/\/+$/, "");
  const paths = [
    "/api/auth/me",
    ...pageRequests(window.location),
    "/api/user/notifications/unread-count",
    "/api/messages/unread-count",
  ];
  // Plain GETs (not the app's `/api/read` tunnel): on a repeat visit their CORS preflights are
  // still cached per URL and the browser revalidates them with ETags (304s); on a first visit
  // they preflight in parallel, as tunnelled requests would.
  const headers = { Accept: "application/json", Authorization: `Bearer ${token}` };
  const entries = new Map<string, BootEntry>();
  for (const path of paths) {
    const url = `${base}${path}`;
    const request = fetch(url, { headers });
    entries.set(url, { token, at: Date.now(), response: request.catch(() => null) });
  }
  window.__odinBoot = entries;
};

try {
  start();
} catch {
  // Best effort: the app sends these requests itself.
}
