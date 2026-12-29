import type { ReactNode } from "react";
import { cn } from "../../shared/lib/cn";

export interface EmptyStateProps {
  title: string;
  description?: ReactNode;
  /** Decorative icon (rendered `aria-hidden`). */
  icon?: ReactNode;
  /** Usually a `<Button>` or a `<Link className={buttonClasses()}>`. */
  action?: ReactNode;
  className?: string;
}

/** "Nothing here yet" state: say what will appear here and how to make it happen. */
export const EmptyState = ({ title, description, icon, action, className }: EmptyStateProps) => (
  <div className={cn("mx-auto flex max-w-sm flex-col items-center px-6 py-12 text-center", className)}>
    {icon && (
      <div
        aria-hidden="true"
        className="mb-4 grid h-14 w-14 place-items-center rounded-full bg-accent-soft text-accent-ink"
      >
        {icon}
      </div>
    )}
    <h2 className="text-2xl font-extrabold tracking-tight text-fg">{title}</h2>
    {description && <p className="mt-2 text-body text-muted">{description}</p>}
    {action && <div className="mt-6">{action}</div>}
  </div>
);

export default EmptyState;
