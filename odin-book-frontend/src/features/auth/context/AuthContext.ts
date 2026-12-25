import { createContext } from "react";
import type { AuthUser } from "@shared/types";
import type { LoginInput, RegisterInput } from "@shared/schemas/auth";
import type { ApiError } from "../../../shared/api/ApiError";

export type LoginCredentials = LoginInput;
export type RegisterCredentials = RegisterInput;

/**
 * - `initializing`: first session check after boot (the app shell waits for it).
 * - `authenticated`: `user` is set.
 * - `anonymous`: no session.
 * - `unreachable`: a stored session couldn't be verified because the API is unreachable or
 *   failing (network/5xx). The token is kept; `retrySession()` tries again (FE-05).
 */
export type SessionStatus = "initializing" | "authenticated" | "anonymous" | "unreachable";

/** Why the last session ended: decides whether /login gets a return path. */
export type SessionEndReason = "logout" | "expired";

export type AuthResult =
  | { success: true; user: AuthUser }
  | {
      success: false;
      /** Message for a form-level alert. */
      error: string;
      /** Per-field messages from the API (`validation_error` details, 409 conflicts). */
      fieldErrors: Record<string, string>;
      status: number;
      cause: unknown;
    };

export interface AuthContextValue {
  user: AuthUser | null;
  status: SessionStatus;
  /** True only while the first session check runs. Profile refreshes never set it (FE-09). */
  loading: boolean;
  /** True while a session check (or a retry of it) is in flight and there is no user yet. */
  checkingSession: boolean;
  /** Set when `status === "unreachable"`. */
  sessionError: ApiError | null;
  endedReason: SessionEndReason | null;
  login: (credentials: LoginCredentials) => Promise<AuthResult>;
  /** Registers and signs in with the returned token. */
  register: (credentials: RegisterCredentials) => Promise<AuthResult>;
  /** Client-side logout: forgets the token, closes realtime, clears every cached query (FE-01). */
  logout: () => void;
  /** Ends the session because the server rejected it (401). */
  expireSession: () => void;
  /** Stores a re-issued token for the same user (password change) without touching the cache. */
  replaceToken: (token: string) => void;
  /** Silently re-fetches the current user; resolves with it (or `null` on failure). */
  updateUser: () => Promise<AuthUser | null>;
  /** Replaces the cached current user, e.g. with the `AuthUser` returned by `PATCH /api/user/me`. */
  setUser: (user: AuthUser) => void;
  /** Retries the session check after `unreachable`. */
  retrySession: () => void;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export default AuthContext;
