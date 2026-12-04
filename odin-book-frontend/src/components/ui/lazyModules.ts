import type { ComponentType } from "react";
import type { AccountDrawerViewProps } from "../AccountDrawerView";
import type { ModalProps } from "./Modal";

/**
 * A component module loaded on demand (once; retried after a failure), with an idle-time
 * preload so it is usually ready before anyone needs it.
 */
export interface LazyModule<P> {
  load: () => Promise<ComponentType<P>>;
  get: () => ComponentType<P> | null;
  preloadWhenIdle: () => void;
  subscribe: (listener: () => void) => () => void;
}

export function lazyModule<P>(importer: () => Promise<{ default: ComponentType<P> }>): LazyModule<P> {
  let view: ComponentType<P> | null = null;
  let loading: Promise<ComponentType<P>> | null = null;
  let idleScheduled = false;
  const listeners = new Set<() => void>();

  const load = () =>
    (loading ??= importer().then(
      (module) => {
        view = module.default;
        listeners.forEach((listener) => listener());
        return module.default;
      },
      (error: unknown) => {
        loading = null;
        throw error;
      },
    ));

  return {
    load,
    get: () => view,
    preloadWhenIdle: () => {
      if (idleScheduled || view) return;
      idleScheduled = true;
      const run = () => void load().catch(() => undefined);
      if (typeof window.requestIdleCallback === "function") window.requestIdleCallback(run, { timeout: 4000 });
      else window.setTimeout(run, 2000);
    },
    subscribe: (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
}

export const modalModule = lazyModule<ModalProps>(() => import("./ModalView"));
export const accountDrawerModule = lazyModule<AccountDrawerViewProps>(() => import("../AccountDrawerView"));
