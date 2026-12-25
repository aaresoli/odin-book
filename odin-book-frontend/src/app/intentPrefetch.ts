import { prefetchRoute } from "./routePrefetch";

const HOVER_DELAY_MS = 60;

const linkHref = (target: EventTarget | null): string | null => {
  const anchor = target instanceof Element ? target.closest("a[href]") : null;
  if (!(anchor instanceof HTMLAnchorElement) || anchor.target === "_blank" || anchor.hasAttribute("download")) {
    return null;
  }
  return anchor.origin === window.location.origin ? anchor.href : null;
};

/**
 * Prefetches a page's code and data when the user shows intent to open it: pressing an in-app
 * link (~100 ms before the click on touch and mouse) or hovering one briefly. Requests dedupe
 * with the module and query caches, so repeated hovers cost nothing while the data is fresh.
 */
export function installIntentPrefetch(): () => void {
  let hoverTimer: ReturnType<typeof setTimeout> | undefined;
  let hovered: string | null = null;

  const onPointerDown = (event: PointerEvent) => {
    const href = linkHref(event.target);
    if (href) prefetchRoute(href);
  };
  const onMouseOver = (event: MouseEvent) => {
    const href = linkHref(event.target);
    if (href === hovered) return;
    hovered = href;
    clearTimeout(hoverTimer);
    if (href) hoverTimer = setTimeout(() => prefetchRoute(href), HOVER_DELAY_MS);
  };

  document.addEventListener("pointerdown", onPointerDown, { capture: true, passive: true });
  document.addEventListener("mouseover", onMouseOver, { passive: true });
  return () => {
    clearTimeout(hoverTimer);
    document.removeEventListener("pointerdown", onPointerDown, { capture: true });
    document.removeEventListener("mouseover", onMouseOver);
  };
}
