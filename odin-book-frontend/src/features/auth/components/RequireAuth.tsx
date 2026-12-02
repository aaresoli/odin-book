import { Navigate, Outlet, useLocation } from "react-router-dom";
import { LogOut } from "lucide-react";
import useAuth from "../context/useAuth";
import BootScreen from "../../../components/BootScreen";
import { ErrorState } from "../../../components/ui/ErrorState";
import { Button } from "../../../components/ui/Button";
import { LogoMark } from "../../../components/ui/Logo";
import { getErrorMessage } from "../../../shared/api/ApiError";
import RealtimeProvider from "../../realtime/RealtimeProvider";

/** Stored session, but the API can't be reached: keep the session and offer a retry (FE-05). */
const SessionUnavailable = () => {
  const { retrySession, checkingSession, sessionError, logout } = useAuth();
  return (
    <main className="flex min-h-[100dvh] flex-col items-center justify-center gap-2 bg-black px-6 text-center text-fg">
      <LogoMark size={48} title="Odin Book" />
      <ErrorState
        className="max-w-md"
        title="Can't reach Odin Book"
        description={
          sessionError?.isNetworkError || !sessionError
            ? "Check your connection. You're still signed in — we'll pick up where you left off."
            : `${getErrorMessage(sessionError)} You're still signed in.`
        }
        onRetry={retrySession}
        retrying={checkingSession}
      />
      <Button variant="ghost" size="sm" onClick={logout} leadingIcon={<LogOut size={16} aria-hidden="true" />}>
        Sign out instead
      </Button>
    </main>
  );
};

/**
 * Guard for signed-in routes. Waits for the first session check only, sends anonymous visitors to
 * /login with the current location (path + search + hash) as the return target — except after an
 * explicit logout — and hosts the tab's single realtime connection.
 */
const RequireAuth = () => {
  const { status, endedReason } = useAuth();
  const location = useLocation();

  if (status === "initializing") return <BootScreen />;
  if (status === "unreachable") return <SessionUnavailable />;
  if (status === "anonymous") {
    return (
      <Navigate
        to="/login"
        replace
        state={endedReason === "logout" ? undefined : { from: location }}
      />
    );
  }

  return (
    <RealtimeProvider>
      <Outlet />
    </RealtimeProvider>
  );
};

export default RequireAuth;
