import type { toast as sonnerToast } from "sonner";

/**
 * `toast` with sonner's call signatures, without sonner (~35 KB) in the entry bundle. The
 * `<ToastHost>` loads sonner on the first toast. Calls are queued until its `<Toaster>` mounts
 * and subscribes.
 */
type Toast = typeof sonnerToast;
type Message = Parameters<Toast>[0];
type Options = Parameters<Toast>[1];

let ready: Toast | null = null;
const pending: Array<(toast: Toast) => void> = [];
const wakers = new Set<() => void>();

const run = (call: (toast: Toast) => void): void => {
  if (ready) {
    call(ready);
    return;
  }
  pending.push(call);
  wakers.forEach((wake) => wake());
};

/** Called by `<ToastHost>` once its `<Toaster>` has mounted: replays queued toasts. */
export const attachToaster = (toast: Toast): void => {
  ready = toast;
  pending.splice(0).forEach((call) => call(toast));
};

/** `<ToastHost>` subscribes to load sonner when a toast is queued. */
export const onToastQueued = (wake: () => void): (() => void) => {
  wakers.add(wake);
  if (pending.length) wake();
  return () => wakers.delete(wake);
};

export const toast = Object.assign((message: Message, options?: Options) => run((t) => t(message, options)), {
  success: (message: Message, options?: Options) => run((t) => t.success(message, options)),
  error: (message: Message, options?: Options) => run((t) => t.error(message, options)),
  dismiss: (id?: string | number) => {
    if (ready || pending.length) run((t) => t.dismiss(id));
  },
});
