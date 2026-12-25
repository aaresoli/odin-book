import { useCallback, useEffect, useState, type ReactNode } from "react";
import AuthContext, {
  type AuthContextValue,
  type LoginCredentials,
  type RegisterCredentials,
} from "./AuthContext";
import { parseJsonResponse } from "../../../shared/api/parseJsonResponse";
import type { AuthUser } from "../../../shared/types";

const TOKEN = import.meta.env.VITE_TOKEN;
const API_URL = import.meta.env.VITE_API_URL;

interface AuthProviderProps {
  children: ReactNode;
}

export const AuthProvider = ({ children }: AuthProviderProps) => {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [loading, setLoading] = useState(() =>
    Boolean(localStorage.getItem(TOKEN)),
  );
  const [error, setError] = useState<string | null>(null);

  const clearError = useCallback(() => setError(null), []);

  const logout = useCallback(() => {
    localStorage.removeItem(TOKEN);
    setUser(null);
  }, []);

  const verifyToken = useCallback(
    async (token: string) => {
      try {
        const response = await fetch(`${API_URL}/api/auth/verify-token`, {
          method: "GET",
          headers: {
            Authorization: `Bearer ${token}`,
            "Content-Type": "application/json",
          },
        });

        if (!response.ok) {
          throw new Error("Token verification failed");
        }

        const data = await parseJsonResponse<AuthUser>(response);
        if (data) setUser(data);
      } catch (verifyError) {
        console.error("Token verification failed:", verifyError);
        logout();
      } finally {
        setLoading(false);
      }
    },
    [logout],
  );

  useEffect(() => {
    const token = localStorage.getItem(TOKEN);
    if (token) {
      // Verifying the persisted session is the external synchronization this
      // effect owns; state updates happen after the request settles.
      // eslint-disable-next-line react-hooks/set-state-in-effect
      void verifyToken(token);
    }
  }, [verifyToken]);

  const login = async (credentials: LoginCredentials) => {
    setLoading(true);
    setError(null);

    try {
      const response = await fetch(`${API_URL}/api/auth/login`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(credentials),
      });
      const data = await parseJsonResponse<{ token?: string; user?: AuthUser; message?: string }>(
        response,
      );

      if (!response.ok) {
        throw new Error(data?.message || "Login failed");
      }

      const { token, user: loggedInUser } = data || {};
      if (!token || !loggedInUser) {
        throw new Error("Login returned an invalid response.");
      }

      localStorage.setItem(TOKEN, token);
      setUser(loggedInUser);
      return { success: true } as const;
    } catch (loginError) {
      const message = (loginError as Error)?.message || "Login failed";
      setError(message);
      return { success: false, error: message } as const;
    } finally {
      setLoading(false);
    }
  };

  const updateUser = useCallback(() => {
    const token = localStorage.getItem(TOKEN);
    if (!token) {
      logout();
      setLoading(false);
      return;
    }
    setLoading(true);
    void verifyToken(token);
  }, [logout, verifyToken]);

  const register = async (formData: RegisterCredentials) => {
    setLoading(true);
    setError(null);

    try {
      const response = await fetch(`${API_URL}/api/auth/register`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ...formData,
          handler: formData.handler.replace(/^@+/, ""),
        }),
      });

      const data = await parseJsonResponse<{ message?: string }>(response);
      if (!response.ok) {
        throw new Error(data?.message || "Unexpected error");
      }
      return { success: true } as const;
    } catch (registerError) {
      const message = (registerError as Error)?.message || "Register failed";
      setError(message);
      return { success: false, error: message } as const;
    } finally {
      setLoading(false);
    }
  };

  const value: AuthContextValue = {
    user,
    login,
    logout,
    loading,
    register,
    error,
    clearError,
    updateUser,
  };

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
};
