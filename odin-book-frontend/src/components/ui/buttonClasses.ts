import { cn } from "../../shared/lib/cn";

export type ButtonVariant = "primary" | "contrast" | "secondary" | "ghost" | "danger";
export type ButtonSize = "sm" | "md" | "lg";

const base =
  "inline-flex select-none items-center justify-center gap-2 whitespace-nowrap rounded-full font-semibold transition-colors duration-150 disabled:cursor-not-allowed disabled:opacity-50";

const variants: Record<ButtonVariant, string> = {
  primary: "bg-accent text-accent-fg hover:bg-accent/90",
  contrast: "bg-fg text-black hover:bg-fg/90",
  secondary: "border border-border-strong bg-transparent text-fg hover:bg-white/[0.06]",
  ghost: "bg-transparent text-fg hover:bg-white/[0.08]",
  danger: "bg-danger-strong text-white hover:bg-danger-strong/90",
};

const sizes: Record<ButtonSize, string> = {
  sm: "h-8 px-4 text-sm",
  md: "h-10 px-5 text-[15px]",
  lg: "h-12 px-6 text-base",
};

/** Class string for elements that must look like a button but aren't one (e.g. `<Link>`). */
export const buttonClasses = ({
  variant = "primary",
  size = "md",
  block = false,
  className,
}: {
  variant?: ButtonVariant;
  size?: ButtonSize;
  block?: boolean;
  className?: string;
} = {}) => cn(base, variants[variant], sizes[size], block && "w-full", className);
