import * as Dialog from "@radix-ui/react-dialog";
import { AnimatePresence, motion } from "framer-motion";
import { ChevronLeft, ChevronRight, X } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { cn } from "../../shared/lib/cn";
import type { MediaItem } from "../../shared/types";

export interface MediaLightboxProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  media: MediaItem[];
  initialIndex?: number;
}

export const MediaLightbox = ({
  open,
  onOpenChange,
  media,
  initialIndex = 0,
}: MediaLightboxProps) => {
  const [index, setIndex] = useState(initialIndex);

  useEffect(() => {
    if (open) setIndex(initialIndex);
  }, [initialIndex, open]);

  const goPrev = useCallback(() => {
    setIndex((current) => (current === 0 ? media.length - 1 : current - 1));
  }, [media.length]);

  const goNext = useCallback(() => {
    setIndex((current) => (current === media.length - 1 ? 0 : current + 1));
  }, [media.length]);

  useEffect(() => {
    if (!open) return undefined;
    const handler = (event: KeyboardEvent) => {
      if (event.key === "ArrowLeft") goPrev();
      if (event.key === "ArrowRight") goNext();
    };
    window.addEventListener("keydown", handler);
    return () => window.removeEventListener("keydown", handler);
  }, [goNext, goPrev, open]);

  if (media.length === 0) return null;
  const current = media[index] ?? media[0];

  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <AnimatePresence>
        {open && (
          <Dialog.Portal forceMount>
            <Dialog.Overlay asChild>
              <motion.div
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                transition={{ duration: 0.2 }}
                className="fixed inset-0 z-50 bg-black/95"
              />
            </Dialog.Overlay>
            <Dialog.Content asChild>
              <motion.div
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                transition={{ duration: 0.15 }}
                className="fixed inset-0 z-50 flex items-center justify-center"
              >
                <Dialog.Close asChild>
                  <button
                    aria-label="Close media viewer"
                    className="absolute right-4 top-4 z-10 rounded-full bg-black/60 p-2 text-white transition hover:scale-105"
                  >
                    <X size={24} />
                  </button>
                </Dialog.Close>

                {media.length > 1 && (
                  <>
                    <button
                      aria-label="Previous"
                      onClick={goPrev}
                      className="absolute left-4 z-10 rounded-full bg-black/60 p-2 text-white transition hover:scale-105"
                    >
                      <ChevronLeft size={28} />
                    </button>
                    <button
                      aria-label="Next"
                      onClick={goNext}
                      className="absolute right-4 z-10 rounded-full bg-black/60 p-2 text-white transition hover:scale-105"
                    >
                      <ChevronRight size={28} />
                    </button>
                  </>
                )}

                <motion.div
                  key={`${current.url}-${index}`}
                  initial={{ opacity: 0, scale: 0.96 }}
                  animate={{ opacity: 1, scale: 1 }}
                  className="max-h-[90vh] max-w-[90vw]"
                >
                  {current.type === "VIDEO" ? (
                    <video
                      src={current.url}
                      className="max-h-[90vh] max-w-[90vw] rounded-lg"
                      controls
                      autoPlay
                    />
                  ) : (
                    <img
                      src={current.url}
                      alt="Media preview"
                      className={cn("max-h-[90vh] max-w-[90vw] rounded-lg")}
                    />
                  )}
                </motion.div>

                {media.length > 1 && (
                  <div className="absolute bottom-4 left-1/2 -translate-x-1/2 rounded-full bg-black/60 px-3 py-1 text-xs text-white">
                    {index + 1} / {media.length}
                  </div>
                )}
              </motion.div>
            </Dialog.Content>
          </Dialog.Portal>
        )}
      </AnimatePresence>
    </Dialog.Root>
  );
};
