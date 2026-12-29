import { useEffect, useState, type ComponentType } from "react";
import type { ToasterProps } from "sonner";
import { useResolvedTheme } from "../shared/lib/theme";
import { attachToaster, onToastQueued } from "../shared/lib/toast";

type Sonner = typeof import("sonner");

const TOASTER_PROPS: ToasterProps = {
  position: "bottom-center",
  offset: 24,
  mobileOffset: { bottom: "calc(4.5rem + env(safe-area-inset-bottom))" },
  toastOptions: {
    classNames: {
      toast: "rounded-2xl! border! border-border! bg-surface-raised! text-fg! shadow-elevated! font-sans!",
      description: "text-muted!",
      actionButton: "bg-accent! text-accent-fg! font-semibold! rounded-full!",
      cancelButton: "bg-tint/10! text-fg! rounded-full!",
    },
  },
};

/** Mounts sonner's `<Toaster>` on the first toast. */
function Mounted({ sonner }: { sonner: Sonner }) {
  const theme = useResolvedTheme();
  // Child effects run first: the Toaster has subscribed to toasts before this replays them.
  useEffect(() => attachToaster(sonner.toast), [sonner]);
  const Toaster = sonner.Toaster as ComponentType<ToasterProps>;
  return <Toaster {...TOASTER_PROPS} theme={theme} />;
}

export default function ToastHost() {
  const [sonner, setSonner] = useState<Sonner | null>(null);

  useEffect(() => {
    let active = true;
    let started = false;
    const load = () => {
      if (started) return;
      started = true;
      void import("sonner").then(
        (module) => active && setSonner(module),
        () => {
          started = false; // retry on the next toast
        },
      );
    };
    const unsubscribe = onToastQueued(load);
    return () => {
      active = false;
      unsubscribe();
    };
  }, []);

  return sonner ? <Mounted sonner={sonner} /> : null;
}
