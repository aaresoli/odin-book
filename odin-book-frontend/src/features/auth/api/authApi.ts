import type { AuthResponse, AuthUser, PasswordChangeResponse } from "@shared/types";
import type { ChangePasswordInput, LoginInput, RegisterInput } from "@shared/schemas/auth";
import { apiFetch } from "../../../shared/api/authenticatedFetch";

/** `POST /api/auth/login` → `{ token, user }`. */
export const loginRequest = (credentials: LoginInput, signal?: AbortSignal) =>
  apiFetch<AuthResponse>("/api/auth/login", { method: "POST", body: credentials, auth: false, signal });

/** `POST /api/auth/register` → 201 `{ success, token, user }` (the user is signed in). */
export const registerRequest = (input: RegisterInput, signal?: AbortSignal) =>
  apiFetch<AuthResponse>("/api/auth/register", { method: "POST", body: input, auth: false, signal });

/** `GET /api/auth/me` → the current `AuthUser` (401 when the session is invalid). */
export const fetchMe = (signal?: AbortSignal) => apiFetch<AuthUser>("/api/auth/me", { signal });

/** `POST /api/auth/password` → `{ token }`; every other session is revoked. */
export const changePasswordRequest = (input: ChangePasswordInput) =>
  apiFetch<PasswordChangeResponse>("/api/auth/password", { method: "POST", body: input });

/** `POST /api/auth/logout-all` → 204; revokes every session including this one. */
export const logoutAllRequest = () => apiFetch<null>("/api/auth/logout-all", { method: "POST" });
