/** Base URL of the Odin Book API (no trailing slash), e.g. `http://localhost:3000`. */
export const API_URL: string = (import.meta.env.VITE_API_URL || "").replace(/\/+$/, "");

/** localStorage key holding the bearer token (ADR-003 / D1). */
export const TOKEN_STORAGE_KEY: string = import.meta.env.VITE_TOKEN;

/** Absolute URL for an API path (`/api/...`). */
export const apiUrl = (path: string): string => `${API_URL}${path}`;
