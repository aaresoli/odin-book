import * as Dialog from "@radix-ui/react-dialog";
import { ChevronLeft, ChevronRight, X } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import type { MediaLightboxProps } from "./MediaLightbox";

const controlClass =
  "grid h-11 w-11 place-items-center rounded-full bg-black/60 text-white backdrop-blur-sm transition-colors hover:bg-white/15";

const MediaLightboxDialog = ({ open, onOpenChange, media, initialIndex = 0 }: MediaLightboxProps) => {
  const [index, setIndex] = useState(initialIndex);
  // The item this opening started from (null while closed): each opening starts at `initialIndex`.
  const [openedAt, setOpenedAt] = useState<number | null>(null);
  const startAt = open ? initialIndex : null;
  if (openedAt !== startAt) {
    setOpenedAt(startAt);
    if (startAt !== null) setIndex(startAt);
  }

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

  const current = media[index] ?? media[0];
  if (!current) return null;
  const total = media.length;
  const position = `${index + 1} of ${total}`;
  const kind = current.type === "VIDEO" ? "Video" : "Image";

  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-overlay bg-black/95 data-[state=closed]:animate-fade-out data-[state=open]:animate-fade-in" />
        <Dialog.Content
          aria-describedby={undefined}
          aria-roledescription={total > 1 ? "carousel" : undefined}
          className="fixed inset-0 z-overlay flex items-center justify-center outline-hidden data-[state=closed]:animate-fade-out data-[state=open]:animate-fade-in"
        >
          <Dialog.Title className="sr-only">{total > 1 ? `${kind} ${position}` : kind}</Dialog.Title>
          <Dialog.Close asChild>
            <button
              type="button"
              aria-label="Close media viewer"
              className={`${controlClass} absolute right-4 top-[calc(1rem+var(--safe-top))] z-10`}
            >
              <X size={22} aria-hidden="true" />
            </button>
          </Dialog.Close>

          {total > 1 && (
            <>
              <button
                type="button"
                aria-label="Previous"
                onClick={goPrev}
                className={`${controlClass} absolute left-3 z-10 sm:left-4`}
              >
                <ChevronLeft size={26} aria-hidden="true" />
              </button>
              <button
                type="button"
                aria-label="Next"
                onClick={goNext}
                className={`${controlClass} absolute right-3 z-10 sm:right-4`}
              >
                <ChevronRight size={26} aria-hidden="true" />
              </button>
            </>
          )}

          <div key={`${current.url}-${index}`} className="max-h-[90dvh] max-w-[92vw] animate-fade-in">
            {current.type === "VIDEO" ? (
              // User uploads carry no caption tracks; the media's alt text is exposed instead.
              // eslint-disable-next-line jsx-a11y/media-has-caption
              <video
                src={current.url}
                className="max-h-[90dvh] max-w-[92vw] rounded-lg"
                controls
                playsInline
                aria-label={current.alt || (total > 1 ? `Video ${position}` : "Video")}
              />
            ) : (
              <img
                src={current.url}
                alt={current.alt ?? ""}
                className="max-h-[90dvh] max-w-[92vw] rounded-lg object-contain"
              />
            )}
          </div>

          {total > 1 && (
            <div
              aria-live="polite"
              className="absolute bottom-[calc(1rem+var(--safe-bottom))] left-1/2 -translate-x-1/2 rounded-full bg-black/60 px-3 py-1 text-xs text-white"
            >
              {index + 1} / {total}
            </div>
          )}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
};

export default MediaLightboxDialog;
