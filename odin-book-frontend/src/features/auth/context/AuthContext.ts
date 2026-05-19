import { createContext } from "react";
import type { AuthUser } from "../../../shared/types";

export interface LoginCredentials {
  email: string;
  password: string;
}

export interface RegisterCredentials extends LoginCredentials {
  username: string;
  handler: string;
}

export interface AuthResult {
  success: boolean;
  error?: string;
}

export interface AuthContextValue {
  user: AuthUser | null;
  loading: boolean;
  error: string | null;
  login: (credentials: LoginCredentials) => Promise<AuthResult>;
  register: (credentials: RegisterCredentials) => Promise<AuthResult>;
  logout: () => void;
  clearError: () => void;
  updateUser: () => void;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export default AuthContext;
