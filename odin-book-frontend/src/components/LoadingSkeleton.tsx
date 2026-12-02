import { ArrowLeft } from "lucide-react";
import { useNavigate } from "react-router-dom";
import { Skeleton } from "./ui/Skeleton";

/** Mirrors the real post card: 40px avatar, two header bars, body lines, action row. */
const PostSkeleton = () => (
  <div className="flex gap-3 border-b border-border px-4 py-3">
    <Skeleton className="h-10 w-10 shrink-0 rounded-full" />
    <div className="flex-1 space-y-3 pt-1">
      <div className="flex items-center gap-2">
        <Skeleton className="h-3 w-24" />
        <Skeleton className="h-3 w-16" />
      </div>
      <div className="space-y-2">
        <Skeleton className="h-3 w-full" />
        <Skeleton className="h-3 w-4/5" />
      </div>
      <div className="flex max-w-[425px] justify-between pt-1">
        {Array.from({ length: 4 }).map((_, index) => (
          <Skeleton key={index} className="h-3.5 w-8" />
        ))}
      </div>
    </div>
  </div>
);

const ProfileHeaderSkeleton = () => {
  const navigate = useNavigate();
  return (
    <div className="relative">
      <div className="sticky top-0 z-10 flex h-14 items-center gap-6 border-b border-border bg-black/80 pl-2 backdrop-blur-md">
        <button
          type="button"
          aria-label="Go back"
          className="grid h-9 w-9 place-items-center rounded-full text-fg hover:bg-white/10"
          onClick={() => void navigate(-1)}
        >
          <ArrowLeft size={20} aria-hidden="true" />
        </button>
        <Skeleton className="h-4 w-32" />
      </div>

      <Skeleton className="h-36 w-full rounded-none sm:h-48" />
      <div className="relative px-4">
        <Skeleton className="absolute -top-10 left-4 h-20 w-20 rounded-full border-4 border-black sm:-top-16 sm:h-[134px] sm:w-[134px]" />
        <div className="flex justify-end py-3">
          <Skeleton className="h-9 w-28 rounded-full" />
        </div>
        <div className="mt-6 space-y-3 sm:mt-10">
          <Skeleton className="h-5 w-44" />
          <Skeleton className="h-3.5 w-28" />
          <Skeleton className="h-3.5 w-full" />
          <Skeleton className="h-3.5 w-3/4" />
          <div className="flex gap-4">
            <Skeleton className="h-3.5 w-24" />
            <Skeleton className="h-3.5 w-24" />
          </div>
        </div>
        <div className="mt-5 h-[53px] border-b border-border" />
      </div>
    </div>
  );
};

const LoadingRegion = ({ children, label }: { children: React.ReactNode; label: string }) => (
  <div aria-busy="true" aria-live="polite">
    <span className="sr-only">{label}</span>
    {children}
  </div>
);

export const ProfileSkeletonLoader = () => (
  <LoadingRegion label="Loading profile…">
    <ProfileHeaderSkeleton />
    {Array.from({ length: 4 }).map((_, index) => (
      <PostSkeleton key={index} />
    ))}
  </LoadingRegion>
);

export const PostSkeletonLoader = ({ count = 7 }: { count?: number }) => (
  <LoadingRegion label="Loading posts…">
    {Array.from({ length: count }).map((_, index) => (
      <PostSkeleton key={index} />
    ))}
  </LoadingRegion>
);

export default PostSkeletonLoader;
