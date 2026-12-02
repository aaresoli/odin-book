import { Navigate, Outlet, useLocation, type Location } from "react-router-dom";
import useAuth from "../context/useAuth";
import BootScreen from "../../../components/BootScreen";

const AUTH_PATHS = new Set(["/login", "/sign-up"]);

/** Where to go after signing in: the page that sent the user to /login (path + search + hash). */
export const getReturnPath = (state: unknown): string => {
  const from = (state as { from?: Partial<Location> } | null)?.from;
  if (!from?.pathname || !from.pathname.startsWith("/") || from.pathname.startsWith("//")) return "/home";
  if (AUTH_PATHS.has(from.pathname)) return "/home";
  return `${from.pathname}${from.search ?? ""}${from.hash ?? ""}`;
};

/** Guard for /login and /sign-up: signed-in users continue to their return path. */
const RedirectIfAuthenticated = () => {
  const { status } = useAuth();
  const location = useLocation();

  if (status === "initializing") return <BootScreen />;
  if (status === "authenticated") return <Navigate to={getReturnPath(location.state)} replace />;
  return <Outlet />;
};

export default RedirectIfAuthenticated;
