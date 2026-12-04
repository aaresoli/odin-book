import { prefetchRoute } from "./routePrefetch";

const linkHref = (target: EventTarget | null): string | null => {
  const anchor = target instanceof Element ? target.closest("a[href]") : null;
  if (!(anchor instanceof HTMLAnchorElement) || anchor.target === "_blank" || anchor.hasAttribute("download")) {
    return null;
  }
  return anchor.origin === window.location.origin ? anchor.href : null;
};

/**
 * Starts loading a route when the user presses a link with a primary pointer.
 */
export function installIntentPrefetch(): () => void {
  const onPointerDown = (event: PointerEvent) => {
    if (event.button !== 0 || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
    const href = linkHref(event.target);
    if (href) prefetchRoute(href);
  };

  document.addEventListener("pointerdown", onPointerDown, { capture: true, passive: true });
  return () => document.removeEventListener("pointerdown", onPointerDown, { capture: true });
}
