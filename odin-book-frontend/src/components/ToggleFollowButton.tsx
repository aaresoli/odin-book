import { useState, type MouseEvent } from "react";
import useAuth from "../features/auth/context/useAuth";
import useFollowMutation from "../features/social/hooks/useFollowMutation";
import { Button, type ButtonSize } from "./ui/Button";
import { cn } from "../shared/lib/cn";

interface ToggleFollowButtonProps {
  user: { id: string; handler: string };
  /** Current state from the API (`relationship.following`). */
  following: boolean;
  size?: ButtonSize;
  className?: string;
}

/**
 * Follow / Following toggle. "Following" turns into a red "Unfollow" on hover or focus. The
 * accessible name always contains the visible text plus the handle (WCAG 2.5.3) and the button
 * exposes its state with `aria-pressed`. Hidden for the signed-in user.
 */
const ToggleFollowButton = ({ user, following, size = "sm", className }: ToggleFollowButtonProps) => {
  const { user: me } = useAuth();
  const [armed, setArmed] = useState(false);
  const followMutation = useFollowMutation(user.id);

  if (me?.id === user.id) return null;

  const handleClick = (event: MouseEvent) => {
    // Rows that are links (user lists) must not navigate.
    event.preventDefault();
    event.stopPropagation();
    setArmed(false);
    followMutation.mutate({ userId: user.id, handler: user.handler, follow: !following });
  };

  const label = following ? (armed ? "Unfollow" : "Following") : "Follow";

  return (
    <Button
      variant={following ? "secondary" : "contrast"}
      size={size}
      aria-pressed={following}
      aria-label={`${label} @${user.handler}`}
      onClick={handleClick}
      onMouseEnter={() => setArmed(true)}
      onMouseLeave={() => setArmed(false)}
      onFocus={() => setArmed(true)}
      onBlur={() => setArmed(false)}
      className={cn(
        "shrink-0",
        following && "min-w-[6.5rem]",
        following && armed && "border-danger/60 bg-danger-soft text-danger hover:bg-danger-soft",
        className,
      )}
    >
      {label}
    </Button>
  );
};

export default ToggleFollowButton;
