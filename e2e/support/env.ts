/**
 * Single source of truth for the URLs and keys the e2e suite needs.
 *
 * E2E_BASE_URL  – where the SPA is served (vite preview, the nginx image, or a dev server)
 * E2E_API_URL   – the API origin the SPA was built against (VITE_API_URL)
 * E2E_TOKEN_KEY – the localStorage key the SPA stores the JWT under (VITE_TOKEN)
 */
export const baseURL = process.env.E2E_BASE_URL ?? "http://localhost:4173";
export const apiURL = (
  process.env.E2E_API_URL ??
  process.env.VITE_API_URL ??
  "http://localhost:3000"
).replace(/\/+$/, "");
export const tokenKey =
  process.env.E2E_TOKEN_KEY ?? process.env.VITE_TOKEN ?? "odin_book_token";

/** Password used for every user the suite registers (8–72 bytes per the API contract). */
export const E2E_PASSWORD = "e2e-Password-123";
