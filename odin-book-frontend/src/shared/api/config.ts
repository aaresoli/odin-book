/** Base URL of the Odin Book API (no trailing slash), e.g. `http://localhost:3000`. */
export const API_URL: string = (import.meta.env.VITE_API_URL || "").replace(/\/+$/, "");

/** localStorage key holding the bearer token (ADR-003 / D1). */
export const TOKEN_STORAGE_KEY: string = import.meta.env.VITE_TOKEN;

/**
 * Authenticated reads go through `POST /api/read` when the API is on another origin: browsers
 * cache CORS preflights per URL, so one URL means one preflight per two hours instead of one per
 * new post, profile or page cursor (see the API's `middleware/readTunnel.ts`).
 */
export const READ_TUNNEL_PATH = "/api/read";
export const tunnelsReads = (): boolean => {
  if (!API_URL || typeof window === "undefined") return false;
  try {
    return new URL(API_URL, window.location.href).origin !== window.location.origin;
  } catch {
    return false;
  }
};

/** Absolute URL for an API path (`/api/...`). */
export const apiUrl = (path: string): string => `${API_URL}${path}`;
