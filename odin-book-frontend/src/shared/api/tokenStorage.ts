import { TOKEN_STORAGE_KEY } from "./config";

/**
 * Bearer-token persistence. Storage access can throw (private mode, blocked
 * site data), so every call is guarded and degrades to "no token".
 */
export const getToken = (): string | null => {
  try {
    return localStorage.getItem(TOKEN_STORAGE_KEY);
  } catch {
    return null;
  }
};

export const setToken = (token: string): void => {
  try {
    localStorage.setItem(TOKEN_STORAGE_KEY, token);
  } catch {
    // The session still works for this tab; it just won't survive a reload.
  }
};

export const clearToken = (): void => {
  try {
    localStorage.removeItem(TOKEN_STORAGE_KEY);
  } catch {
    // ignore
  }
};
