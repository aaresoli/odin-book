import { lazy, Suspense, useState } from "react";
import type { Media } from "@shared/types";

export interface MediaLightboxProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  media: Media[];
  initialIndex?: number;
}

const MediaLightboxDialog = lazy(() => import("./MediaLightboxDialog"));

/**
 * Full-screen media viewer. The dialog code is code-split and only fetched
 * the first time a lightbox opens, so it stays off the feed's first paint.
 */
export const MediaLightbox = (props: MediaLightboxProps) => {
  const [requested, setRequested] = useState(props.open);
  if (props.open && !requested) setRequested(true);

  if (!requested || props.media.length === 0) return null;

  return (
    <Suspense fallback={null}>
      <MediaLightboxDialog {...props} />
    </Suspense>
  );
};

export default MediaLightbox;
