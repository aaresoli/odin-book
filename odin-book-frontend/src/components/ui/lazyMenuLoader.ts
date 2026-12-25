import type { ComponentType } from "react";
import type { LazyMenuViewProps } from "./LazyMenu";

/** Loading state of the Radix menu module behind `LazyMenu` (kept out of the component file). */
let View: ComponentType<LazyMenuViewProps> | null = null;
let loading: Promise<ComponentType<LazyMenuViewProps>> | null = null;

/** Loads the Radix menu (once; retried after a failure). */
export const loadMenu = (): Promise<ComponentType<LazyMenuViewProps>> =>
  (loading ??= import("./DropdownMenuView").then(
    (module) => {
      View = module.default;
      return View;
    },
    (error: unknown) => {
      loading = null;
      throw error;
    },
  ));

let idleScheduled = false;
export const preloadMenuWhenIdle = () => {
  if (idleScheduled || View) return;
  idleScheduled = true;
  const run = () => void loadMenu().catch(() => undefined);
  if ("requestIdleCallback" in window) window.requestIdleCallback(run, { timeout: 4000 });
  else setTimeout(run, 2000);
};

export const getMenuView = (): ComponentType<LazyMenuViewProps> | null => View;
