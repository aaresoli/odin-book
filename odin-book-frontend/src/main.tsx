import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "./styles/fonts.css";
import App from "./App";
import "./index.css";
import AppProviders from "./app/providers";
import { installIntentPrefetch } from "./app/intentPrefetch";
import { appQueryClient } from "./app/queryClient";
import { fetchMe } from "./features/auth/api/authApi";
import { queryKeys } from "./shared/api/queryKeys";
import { tunnelsReads } from "./shared/api/config";
import { getToken } from "./shared/api/tokenStorage";
import { installThemeSync } from "./shared/lib/theme";

const startupToken = getToken();
if (startupToken) {
  // The signed-in landing page is /home. Replace the URL before the router mounts so it can
  // render Home as soon as auth is ready. MainLayout handles later visits to /.
  if (window.location.pathname === "/") window.history.replaceState(window.history.state, "", "/home");

  // Begin the session check in parallel with the first render. AuthProvider adopts it.
  void appQueryClient()
    .prefetchQuery({ queryKey: queryKeys.auth.me, queryFn: ({ signal }) => fetchMe(signal) })
    .catch(() => undefined);
}

// Sentry is loaded lazily after first paint so it never sits on the critical
// path (and is not downloaded at all when no DSN is configured).
const sentryDsn = import.meta.env.VITE_SENTRY_DSN;
if (sentryDsn) {
  const initSentry = () => {
    void import("@sentry/react").then((Sentry) => {
      Sentry.init({
        dsn: sentryDsn,
        tracesSampleRate: 0.1,
        environment: import.meta.env.MODE,
        // Sentry 11 collects these unless told not to; keep personal data out of reports.
        dataCollection: {
          userInfo: false,
          cookies: false,
          httpHeaders: false,
          httpBodies: [],
          urlQueryParams: false,
        },
      });
    });
  };
  if ("requestIdleCallback" in window) {
    window.requestIdleCallback(initSentry, { timeout: 3000 });
  } else {
    setTimeout(initSentry, 1500);
  }
}

installIntentPrefetch();
installThemeSync();

// Cross-origin API: in-app reads go through `POST /api/read`, whose CORS preflight the browser
// caches after its first use. Make that first use an idle-time session refresh, not the first
// navigation (the page's own first requests are plain GETs; see boot.ts).
if (startupToken && tunnelsReads()) {
  const warmReadTunnel = () =>
    void appQueryClient()
      .refetchQueries({ queryKey: queryKeys.auth.me, type: "active" }, { cancelRefetch: false })
      .catch(() => undefined);
  if ("requestIdleCallback" in window) window.requestIdleCallback(warmReadTunnel, { timeout: 3000 });
  else setTimeout(warmReadTunnel, 1500);
}

const container = document.getElementById("root");
if (!container) throw new Error("Missing #root element");

createRoot(container).render(
  <StrictMode>
    <AppProviders>
      <App />
    </AppProviders>
  </StrictMode>,
);
