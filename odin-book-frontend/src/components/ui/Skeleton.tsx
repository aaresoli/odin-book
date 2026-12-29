import { cn } from "../../shared/lib/cn";

/** Neutral placeholder block. Combine sizes/radii via `className`. */
export const Skeleton = ({ className }: { className?: string }) => (
  <div aria-hidden="true" className={cn("animate-pulse rounded-sm bg-white/[0.07]", className)} />
);

export default Skeleton;
