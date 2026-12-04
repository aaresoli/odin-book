/** A request started by `src/boot.ts` before the app loaded. */
export interface BootEntry {
  token: string;
  /** `Date.now()` when it was sent. */
  at: number;
  /** `null` when the request failed at the network level (the app retries normally). */
  response: Promise<Response | null>;
}

declare global {
  interface Window {
    __odinBoot?: Map<string, BootEntry>;
  }
}

/** Boot responses are only adopted shortly after page load; later reads go to the network. */
const MAX_AGE_MS = 10_000;

/**
 * Takes (once) the boot prefetch for `url` sent with `token`, or `null` when there is none, it
 * was sent with another token, or it is too old. Plain GETs only (the caller checks).
 */
export const takeBootResponse = (url: string, token: string | null): Promise<Response | null> | null => {
  const entries = typeof window === "undefined" ? undefined : window.__odinBoot;
  const entry = entries?.get(url);
  if (!entries || !entry) return null;
  entries.delete(url);
  if (entry.token !== token || Date.now() - entry.at > MAX_AGE_MS) return null;
  return entry.response;
};
