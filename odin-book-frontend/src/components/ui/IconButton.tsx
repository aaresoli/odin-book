import { forwardRef, type ButtonHTMLAttributes, type ReactNode } from "react";
import { cn } from "../../shared/lib/cn";

export type IconButtonTone = "default" | "accent" | "like" | "repost" | "danger";

const tones: Record<IconButtonTone, string> = {
  default: "text-fg hover:bg-white/[0.08]",
  accent: "text-accent hover:bg-accent-soft",
  like: "text-muted hover:bg-like-soft hover:text-like",
  repost: "text-muted hover:bg-repost-soft hover:text-repost",
  danger: "text-muted hover:bg-danger-soft hover:text-danger",
};

const sizes = { sm: "h-8 w-8", md: "h-9 w-9", lg: "h-11 w-11" } as const;

export interface IconButtonProps extends Omit<ButtonHTMLAttributes<HTMLButtonElement>, "children"> {
  /** Required accessible name; also used as the hover tooltip. */
  label: string;
  icon: ReactNode;
  tone?: IconButtonTone;
  size?: keyof typeof sizes;
  /** Hide the native tooltip (e.g. when a visible label sits next to it). */
  noTooltip?: boolean;
}

/** Round icon-only button with a guaranteed accessible name and ≥32px target. */
export const IconButton = forwardRef<HTMLButtonElement, IconButtonProps>(
  ({ label, icon, tone = "default", size = "md", noTooltip, className, type = "button", ...rest }, ref) => (
    <button
      ref={ref}
      type={type}
      aria-label={label}
      title={noTooltip ? undefined : label}
      className={cn(
        "inline-grid shrink-0 place-items-center rounded-full transition-colors disabled:cursor-not-allowed disabled:opacity-40",
        sizes[size],
        tones[tone],
        className,
      )}
      {...rest}
    >
      <span aria-hidden="true" className="contents">
        {icon}
      </span>
    </button>
  ),
);
IconButton.displayName = "IconButton";

export default IconButton;
