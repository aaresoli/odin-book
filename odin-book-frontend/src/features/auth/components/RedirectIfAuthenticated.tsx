import { Navigate, Outlet, useLocation } from "react-router-dom";
import useAuth from "../context/useAuth";
import BootScreen from "../../../components/BootScreen";
import { getReturnPath } from "../returnPath";

/** Guard for /login and /sign-up: signed-in users continue to their return path. */
const RedirectIfAuthenticated = () => {
  const { status } = useAuth();
  const location = useLocation();

  if (status === "initializing") return <BootScreen />;
  if (status === "authenticated") return <Navigate to={getReturnPath(location.state)} replace />;
  return <Outlet />;
};

export default RedirectIfAuthenticated;
