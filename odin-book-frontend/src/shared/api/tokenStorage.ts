import { TOKEN_STORAGE_KEY } from "./config";

/**
 * Bearer-token persistence. Storage access can throw (private mode, blocked site data, quota), so
 * every call is guarded and the token is also kept in memory: the session then works for this tab
 * and just won't survive a reload.
 *
 * localStorage stays the source of truth whenever it works, so a login or logout in another tab
 * is seen here.
 */
let current: string | null = null;
/** A change localStorage rejected, and what it held then: it applies until another tab changes that. */
let unsaved: { token: string | null; stored: string | null } | null = null;

export const getToken = (): string | null => {
  try {
    const stored = localStorage.getItem(TOKEN_STORAGE_KEY);
    if (unsaved && unsaved.stored === stored) return unsaved.token;
    unsaved = null;
    current = stored;
    return stored;
  } catch {
    return current;
  }
};

const save = (token: string | null, write: () => void): void => {
  current = token;
  unsaved = null;
  try {
    write();
  } catch {
    try {
      unsaved = { token, stored: localStorage.getItem(TOKEN_STORAGE_KEY) };
    } catch {
      // Reads are blocked too: getToken falls back to `current`.
    }
  }
};

export const setToken = (token: string): void => save(token, () => localStorage.setItem(TOKEN_STORAGE_KEY, token));

export const clearToken = (): void => save(null, () => localStorage.removeItem(TOKEN_STORAGE_KEY));
