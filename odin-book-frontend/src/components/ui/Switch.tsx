import { useId } from "react";
import { cn } from "../../shared/lib/cn";

export interface SwitchProps {
  checked: boolean;
  onCheckedChange: (checked: boolean) => void;
  label: string;
  description?: string;
  className?: string;
}

/** Labelled on/off switch (`role="switch"`). */
export const Switch = ({ checked, onCheckedChange, label, description, className }: SwitchProps) => {
  const id = useId();
  return (
    <div className={cn("flex items-center justify-between gap-4", className)}>
      <div className="min-w-0">
        <label htmlFor={id} className="text-[15px] font-semibold text-fg">
          {label}
        </label>
        {description && (
          <p id={`${id}-desc`} className="text-sm text-muted">
            {description}
          </p>
        )}
      </div>
      <button
        id={id}
        type="button"
        role="switch"
        aria-checked={checked}
        aria-describedby={description ? `${id}-desc` : undefined}
        onClick={() => onCheckedChange(!checked)}
        className={cn(
          "relative inline-flex h-6 w-11 shrink-0 items-center rounded-full border transition-colors",
          checked ? "border-accent-ink bg-accent" : "border-border-strong bg-tint/10",
        )}
      >
        <span
          aria-hidden="true"
          className={cn(
            "inline-block h-[18px] w-[18px] rounded-full shadow-sm transition-transform",
            checked ? "translate-x-[22px] bg-accent-fg" : "translate-x-[2px] bg-fg",
          )}
        />
      </button>
    </div>
  );
};

export default Switch;
