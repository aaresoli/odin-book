import { useLayoutEffect, useRef } from "react";

/**
 * A ref to the latest committed `value`, for callbacks that outlive a render (subscriptions,
 * observers, in-flight mutations). Updated in a layout effect, so every `useEffect` sees it.
 */
export const useLatest = <T>(value: T): { readonly current: T } => {
  const ref = useRef(value);
  useLayoutEffect(() => {
    ref.current = value;
  }, [value]);
  return ref;
};

export default useLatest;
