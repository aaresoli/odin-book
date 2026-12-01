import { ArrowLeft, Bookmark, Heart, MessageCircle, Repeat2 } from "lucide-react";
import { useNavigate } from "react-router-dom";

const SIZE = 16;

const PostSkeleton = () => (
  <div className="animate-pulse border-b border-white/20 p-4">
    <div className="flex space-x-4">
      <div className="h-10 w-10 rounded-full bg-gray-700" />
      <div className="flex-1 space-y-4">
        <div className="flex items-center space-x-2">
          <div className="h-2.5 w-24 rounded bg-gray-700" />
          <div className="h-2.5 w-24 rounded bg-gray-700" />
        </div>
        <div className="space-y-3">
          <div className="h-2 w-full rounded bg-gray-700" />
          <div className="h-2 w-full rounded bg-gray-700" />
          <div className="h-2 w-1/2 rounded bg-gray-700" />
        </div>
        <div className="flex justify-between">
          <MessageCircle size={SIZE} color="gray" />
          <Repeat2 size={SIZE + 2} color="gray" />
          <Heart size={SIZE} color="gray" />
          <Bookmark size={SIZE} color="gray" />
        </div>
      </div>
    </div>
  </div>
);

const ProfileHeaderSkeleton = () => {
  const navigate = useNavigate();
  return (
    <main className="relative">
      <header className="sticky top-0 z-10 flex h-14 items-center gap-6 border-b border-white/20 bg-black/80 pl-2 backdrop-blur-md">
        <button
          type="button"
          aria-label="Go back"
          className="cursor-pointer rounded-full p-2 hover:scale-110 hover:bg-surface-hover"
          onClick={() => navigate(-1)}
        >
          <ArrowLeft color="white" size={20} />
        </button>
      </header>

      <div className="animate-pulse">
        <div className="h-56 w-full bg-gray-700" />
        <div className="relative px-4">
          <div className="absolute -top-16 left-4 h-[125px] w-[125px] rounded-full border-4 border-black bg-gray-700" />
          <div className="flex justify-end py-2">
            <div className="h-8 w-28 rounded-full bg-gray-700" />
          </div>
          <div className="mt-8 space-y-4">
            <div className="space-y-2">
              <div className="h-4 w-48 rounded bg-gray-700" />
              <div className="h-3 w-32 rounded bg-gray-700" />
            </div>
            <div className="space-y-2">
              <div className="h-3 w-full rounded bg-gray-700" />
              <div className="h-3 w-3/4 rounded bg-gray-700" />
            </div>
            <div className="flex space-x-4">
              <div className="h-3 w-32 rounded bg-gray-700" />
              <div className="h-3 w-32 rounded bg-gray-700" />
            </div>
            <div className="flex space-x-4">
              <div className="h-3 w-24 rounded bg-gray-700" />
              <div className="h-3 w-24 rounded bg-gray-700" />
            </div>
          </div>
          <div className="mt-4 flex justify-between border-b border-white/20">
            <div className="h-10 w-1/4" />
            <div className="h-10 w-1/4" />
            <div className="h-10 w-1/4" />
          </div>
        </div>
      </div>
    </main>
  );
};

export const ProfileSkeletonLoader = () => (
  <div>
    <ProfileHeaderSkeleton />
    <div className="flex flex-col divide-y divide-white/20">
      {Array.from({ length: 5 }).map((_, index) => (
        <PostSkeleton key={index} />
      ))}
    </div>
  </div>
);

export const PostSkeletonLoader = () => (
  <div className="flex flex-col divide-y divide-white/20">
    {Array.from({ length: 7 }).map((_, index) => (
      <PostSkeleton key={index} />
    ))}
  </div>
);

export default PostSkeletonLoader;
