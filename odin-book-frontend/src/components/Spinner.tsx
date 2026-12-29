import { cn } from "../shared/lib/cn";

interface SpinnerProps {
  size?: number;
  /** Text announced to screen readers. */
  label?: string;
  className?: string;
}

/** Accent-coloured spinner inside a polite status region. */
const Spinner = ({ size = 28, label = "Loading…", className }: SpinnerProps) => (
  <div role="status" className={cn("flex h-full items-center justify-center text-accent-ink", className)}>
    <svg
      width={size}
      height={size}
      viewBox="0 0 32 32"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className="animate-spin"
      aria-hidden="true"
    >
      <circle cx="16" cy="16" r="12" stroke="currentColor" strokeOpacity="0.2" strokeWidth="3.5" />
      <path d="M28 16A12 12 0 0 0 16 4" stroke="currentColor" strokeWidth="3.5" strokeLinecap="round" />
    </svg>
    <span className="sr-only">{label}</span>
  </div>
);

export default Spinner;
