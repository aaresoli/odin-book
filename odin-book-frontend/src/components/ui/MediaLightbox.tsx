import { lazy, Suspense, useEffect, useState } from "react";
import type { MediaItem } from "../../shared/types";

export interface MediaLightboxProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  media: MediaItem[];
  initialIndex?: number;
}

const MediaLightboxDialog = lazy(() => import("./MediaLightboxDialog"));

/**
 * Full-screen media viewer. The dialog code is code-split and only fetched
 * the first time a lightbox opens, so it stays off the feed's first paint.
 */
export const MediaLightbox = (props: MediaLightboxProps) => {
  const [requested, setRequested] = useState(props.open);

  useEffect(() => {
    if (props.open) setRequested(true);
  }, [props.open]);

  if (!requested || props.media.length === 0) return null;

  return (
    <Suspense fallback={null}>
      <MediaLightboxDialog {...props} />
    </Suspense>
  );
};

export default MediaLightbox;
