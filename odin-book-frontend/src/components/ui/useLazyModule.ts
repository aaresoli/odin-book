import { useEffect, useSyncExternalStore } from "react";
import type { ComponentType } from "react";
import type { LazyModule } from "./lazyModules";

/** The module's component once loaded; schedules an idle preload, and loads now when `needed`. */
export function useLazyModule<P>(module: LazyModule<P>, needed: boolean): ComponentType<P> | null {
  const View = useSyncExternalStore(module.subscribe, module.get, module.get);
  useEffect(() => {
    if (View) return;
    if (needed) void module.load().catch(() => undefined);
    else module.preloadWhenIdle();
  }, [View, module, needed]);
  return View;
}
