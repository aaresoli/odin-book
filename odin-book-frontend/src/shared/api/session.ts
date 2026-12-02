/**
 * Session epoch and session-scoped abort signal (review R2-02).
 *
 * The epoch increases whenever the signed-in session changes (logout, login, account switch in
 * another tab). Work started in an earlier epoch must not touch the new session's cache:
 * `useSessionMutation` drops callbacks from older epochs, and `apiFetch` aborts every request
 * that was still in flight when the session ended.
 */
let epoch = 0;
let controller = new AbortController();

export const currentSessionEpoch = (): number => epoch;

/** Aborted when the current session ends. */
export const currentSessionSignal = (): AbortSignal => controller.signal;

/** Ends the current session's in-flight work and starts a new epoch. Called by `AuthProvider`. */
export const startNewSessionEpoch = (): number => {
  controller.abort();
  controller = new AbortController();
  epoch += 1;
  return epoch;
};

/** A signal that aborts when either input aborts. */
export const combineSignals = (a: AbortSignal | null | undefined, b: AbortSignal): AbortSignal => {
  if (!a) return b;
  if (typeof AbortSignal.any === "function") return AbortSignal.any([a, b]);
  const combined = new AbortController();
  const abort = () => combined.abort();
  if (a.aborted || b.aborted) abort();
  else {
    a.addEventListener("abort", abort, { once: true });
    b.addEventListener("abort", abort, { once: true });
  }
  return combined.signal;
};
