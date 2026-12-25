import { useState } from "react";
import useFollowMutation from "../features/social/hooks/useFollowMutation";
import type { PublicUser } from "../shared/types";

interface ToggleFollowButtonProps {
  isFollowing: boolean;
  user: PublicUser;
}

const ToggleFollowButton = ({ isFollowing, user }: ToggleFollowButtonProps) => {
  const [hovering, setHovering] = useState(false);
  const followMutation = useFollowMutation();

  const handleClick = (event: React.MouseEvent) => {
    event.preventDefault();
    event.stopPropagation();
    followMutation.mutate({ userId: user.id, handler: user.handler });
  };

  if (!isFollowing) {
    return (
      <button
        type="button"
        onClick={handleClick}
        disabled={followMutation.isPending}
        aria-label={`Follow ${user.username}`}
        className="rounded-full bg-white px-4 py-1.5 text-sm font-bold text-black transition-colors hover:bg-white/90 disabled:cursor-wait disabled:opacity-50"
      >
        Follow
      </button>
    );
  }

  return (
    <button
      type="button"
      onClick={handleClick}
      disabled={followMutation.isPending}
      aria-label={`Unfollow ${user.username}`}
      onMouseEnter={() => setHovering(true)}
      onMouseLeave={() => setHovering(false)}
      className={`w-24 rounded-full border px-4 py-1.5 text-sm font-bold transition-colors disabled:cursor-wait disabled:opacity-50 ${
        hovering
          ? "border-red-700 bg-red-950/20 text-red-500"
          : "border-gray-secondary bg-black text-white"
      }`}
    >
      {hovering ? "Unfollow" : "Following"}
    </button>
  );
};

export default ToggleFollowButton;
