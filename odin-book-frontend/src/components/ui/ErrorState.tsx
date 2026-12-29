import { AlertCircle, RotateCw } from "lucide-react";
import type { ReactNode } from "react";
import { cn } from "../../shared/lib/cn";
import { Button } from "./Button";

export interface ErrorStateProps {
  title?: string;
  description?: ReactNode;
  /** Shows a Retry button (typically a query's `refetch`). */
  onRetry?: () => void;
  retrying?: boolean;
  /** One-line variant for sidebars and widgets. */
  compact?: boolean;
  className?: string;
}

/**
 * Error state announced to assistive tech (`role="alert"`). Render it
 * *instead of* the empty state — never both.
 */
export const ErrorState = ({
  title = "Something went wrong",
  description = "Check your connection and try again.",
  onRetry,
  retrying = false,
  compact = false,
  className,
}: ErrorStateProps) => {
  if (compact) {
    return (
      <div role="alert" className={cn("flex items-center justify-between gap-3 px-4 py-3 text-sm", className)}>
        <span className="text-muted">{title}</span>
        {onRetry && (
          <button
            type="button"
            onClick={onRetry}
            disabled={retrying}
            className="inline-flex items-center gap-1.5 rounded-full px-2 py-1 font-semibold text-accent-ink hover:bg-accent-soft disabled:opacity-50"
          >
            <RotateCw size={14} aria-hidden="true" className={retrying ? "animate-spin" : undefined} />
            Retry
          </button>
        )}
      </div>
    );
  }

  return (
    <div role="alert" className={cn("mx-auto flex max-w-sm flex-col items-center px-6 py-12 text-center", className)}>
      <div
        aria-hidden="true"
        className="mb-4 grid h-14 w-14 place-items-center rounded-full bg-danger-soft text-danger"
      >
        <AlertCircle size={26} />
      </div>
      <h2 className="text-xl font-bold text-fg">{title}</h2>
      {description && <p className="mt-2 text-body text-muted">{description}</p>}
      {onRetry && (
        <Button
          variant="secondary"
          className="mt-6"
          onClick={onRetry}
          loading={retrying}
          leadingIcon={<RotateCw size={16} aria-hidden="true" />}
        >
          Retry
        </Button>
      )}
    </div>
  );
};

export default ErrorState;
