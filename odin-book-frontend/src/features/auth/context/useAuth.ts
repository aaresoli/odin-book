import { useContext } from "react";
import AuthContext, { type AuthContextValue } from "./AuthContext";

const useAuth = (): AuthContextValue => {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error("useAuth must be used inside an AuthProvider");
  }
  return context;
};

export default useAuth;
