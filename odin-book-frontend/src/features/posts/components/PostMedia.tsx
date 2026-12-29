import { memo, useState, type CSSProperties } from "react";
import type { Media } from "@shared/types";
import { MediaLightbox } from "../../../components/ui/MediaLightbox";
import { cn } from "../../../shared/lib/cn";
import { imageSources } from "../../../shared/lib/imageSources";

interface PostMediaProps {
  media: Media[];
  /** `false` renders plain thumbnails (quote cards): no buttons, no lightbox. */
  interactive?: boolean;
  /** Smaller layout for quote cards. */
  compact?: boolean;
}

/** Portrait images are cropped to a square in the feed (the lightbox shows them whole). */
const MIN_RATIO = 1;
const MAX_RATIO = 2;
const SINGLE_IMAGE_WIDTHS = [400, 480, 640, 800, 1200];
const GRID_IMAGE_WIDTHS = [200, 240, 320, 480, 640];

/** Single items keep their own (clamped) aspect ratio; reserves space before load (no CLS). */
const singleRatio = (item: Media, compact: boolean): number => {
  if (compact) return 16 / 9;
  if (item.width && item.height) return Math.min(MAX_RATIO, Math.max(MIN_RATIO, item.width / item.height));
  return 16 / 9;
};

const gridClasses: Record<number, string> = {
  2: "grid-cols-2 grid-rows-1",
  3: "grid-cols-2 grid-rows-2",
  4: "grid-cols-2 grid-rows-2",
};

const kindLabel = (item: Media) => (item.type === "VIDEO" ? "video" : item.type === "GIF" ? "GIF" : "image");

/**
 * Media grid for a post (1–4 items). Images use responsive CDN variants and intrinsic
 * dimensions (FE-27). Alt text from the API is rendered; without it, the open button is named
 * "Open image 1 of 3" instead of inventing alt text (UX-30). The lightbox gets **this** post's media
 * (FE-14).
 */
const PostMedia = ({ media, interactive = true, compact = false }: PostMediaProps) => {
  const [lightbox, setLightbox] = useState<{ open: boolean; index: number }>({ open: false, index: 0 });
  const items = media.slice(0, 4);
  if (items.length === 0) return null;
  const count = items.length;
  const single = count === 1;

  const containerStyle: CSSProperties = single
    ? { aspectRatio: String(singleRatio(items[0], compact)) }
    : { aspectRatio: "16 / 9" };

  return (
    <>
      <div
        className={cn(
          "mt-3 overflow-hidden rounded-2xl border border-border bg-surface",
          !single && `grid gap-0.5 ${gridClasses[count]}`,
        )}
        style={containerStyle}
      >
        {items.map((item, index) => {
          const cellClass = cn(
            "relative h-full w-full min-h-0 overflow-hidden",
            count === 3 && index === 0 && "row-span-2",
          );
          const position = `${index + 1} of ${count}`;
          const alt = item.alt?.trim() || "";

          if (item.type === "VIDEO") {
            return (
              <div key={item.id || item.url} className={cellClass}>
                {interactive ? (
                  // User uploads carry no caption tracks; the media's alt text is exposed instead.
                  // eslint-disable-next-line jsx-a11y/media-has-caption
                  <video
                    src={item.url}
                    controls
                    playsInline
                    preload="metadata"
                    width={item.width ?? undefined}
                    height={item.height ?? undefined}
                    aria-label={alt || (count > 1 ? `Video ${position}` : "Video")}
                    className="h-full w-full bg-black object-contain"
                  />
                ) : (
                  <video
                    src={item.url}
                    preload="metadata"
                    muted
                    playsInline
                    aria-hidden="true"
                    tabIndex={-1}
                    className="h-full w-full bg-black object-cover"
                  />
                )}
              </div>
            );
          }

          const image = (
            <img
              {...(item.type === "IMAGE"
                ? imageSources(
                    item.url,
                    single ? SINGLE_IMAGE_WIDTHS : GRID_IMAGE_WIDTHS,
                    single
                      ? "auto, (min-width: 640px) 568px, calc(100vw - 32px)"
                      : "auto, (min-width: 640px) 284px, calc(50vw - 16px)",
                  )
                : { src: item.url })}
              alt={alt}
              width={item.width ?? undefined}
              height={item.height ?? undefined}
              loading="lazy"
              decoding="async"
              className="h-full w-full object-cover"
            />
          );
          const badges = (
            <span className="pointer-events-none absolute bottom-2 left-2 flex gap-1" aria-hidden="true">
              {item.type === "GIF" && (
                <span className="rounded-sm bg-black/75 px-1.5 py-0.5 text-[11px] font-bold text-white">GIF</span>
              )}
              {alt && (
                <span className="rounded-sm bg-black/75 px-1.5 py-0.5 text-[11px] font-bold text-white">ALT</span>
              )}
            </span>
          );

          if (!interactive) {
            return (
              <div key={item.id || item.url} className={cellClass}>
                {image}
                {badges}
              </div>
            );
          }

          return (
            <button
              key={item.id || item.url}
              type="button"
              className={cn(cellClass, "block")}
              aria-label={alt ? undefined : `Open ${kindLabel(item)} ${position}`}
              title={alt || undefined}
              onClick={() => setLightbox({ open: true, index })}
            >
              {image}
              {badges}
            </button>
          );
        })}
      </div>
      {interactive && (
        <MediaLightbox
          open={lightbox.open}
          onOpenChange={(open) => setLightbox((current) => ({ ...current, open }))}
          media={items}
          initialIndex={lightbox.index}
        />
      )}
    </>
  );
};

export default memo(PostMedia);
