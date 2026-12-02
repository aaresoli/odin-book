import { useSyncExternalStore } from "react";

/**
 * Remembers (for this tab) that the server answered `503 uploads_disabled`, so every composer
 * disables its media button with an explanation instead of failing again.
 */
let unavailable = false;
const listeners = new Set<() => void>();

export const markUploadsUnavailable = () => {
  if (unavailable) return;
  unavailable = true;
  listeners.forEach((listener) => listener());
};

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};

export const useUploadsUnavailable = (): boolean => useSyncExternalStore(subscribe, () => unavailable);

/** Test seam. */
export const resetUploadAvailability = () => {
  unavailable = false;
  listeners.forEach((listener) => listener());
};
