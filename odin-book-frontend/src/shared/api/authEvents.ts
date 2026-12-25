/**
 * Tiny pub/sub between the API client and the session owner (AuthProvider).
 * `apiFetch` reports a 401 here; AuthProvider ends the session and the route
 * guard redirects to /login with the current path as the return target.
 */
export interface UnauthorizedEvent {
  /** The token the failed request was sent with (a stale request must not end a newer session). */
  token: string;
}

type Listener = (event: UnauthorizedEvent) => void;

const listeners = new Set<Listener>();

export const onUnauthorized = (listener: Listener): (() => void) => {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
};

export const emitUnauthorized = (event: UnauthorizedEvent): void => {
  for (const listener of [...listeners]) listener(event);
};
