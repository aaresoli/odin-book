import { Navigate, Outlet, useLocation } from "react-router-dom";
import useAuth from "../features/auth/context/useAuth";
import BootScreen from "./BootScreen";

const ProtectedLayout = () => {
  const { user, loading } = useAuth();
  const location = useLocation();

  if (loading) return <BootScreen />;

  if (!user) {
    return <Navigate to="/login" replace state={{ from: location }} />;
  }

  return <Outlet />;
};

export default ProtectedLayout;
