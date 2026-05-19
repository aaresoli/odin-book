import { Navigate, Outlet, useLocation } from "react-router-dom";
import useAuth from "../features/auth/context/useAuth";

const AuthLayout = () => {
  const { user } = useAuth();
  const location = useLocation();
  const locationState = location.state as { from?: { pathname?: string } } | null;
  const from = locationState?.from?.pathname || "/home";

  if (user) return <Navigate to={from} replace />;
  return <Outlet />;
};

export default AuthLayout;
