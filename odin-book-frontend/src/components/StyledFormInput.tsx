import { useId } from "react";
import { cn } from "../shared/lib/cn";

interface StyledFormInputProps {
  label: string;
  value: string;
  onChange: (value: string) => void;
  maxLength: number;
  isTextArea?: boolean;
  error?: string | null;
  type?: string;
  /** Form field name; defaults to the lower-cased label. */
  name?: string;
  autoComplete?: string;
  placeholder?: string;
  hint?: string;
}

/**
 * Floating-label field with a live character count. Errors and hints are
 * linked with `aria-describedby`, and the field is marked `aria-invalid`.
 */
const StyledFormInput = ({
  label,
  value,
  onChange,
  maxLength,
  isTextArea = false,
  error,
  type = "text",
  name,
  autoComplete,
  placeholder,
  hint,
}: StyledFormInputProps) => {
  const id = useId();
  const errorId = `${id}-error`;
  const hintId = `${id}-hint`;
  const countId = `${id}-count`;
  const describedBy = [error ? errorId : null, hint ? hintId : null, countId].filter(Boolean).join(" ");
  const nearLimit = value.length >= maxLength - 10;

  const handleChange = (next: string) => {
    if (next.length <= maxLength || next.length < value.length) onChange(next);
  };

  const fieldProps = {
    id,
    value,
    name: name ?? label.toLowerCase(),
    autoComplete: autoComplete ?? (isTextArea ? "off" : label.toLowerCase().includes("name") ? "name" : "off"),
    placeholder,
    "aria-invalid": error ? true : undefined,
    "aria-describedby": describedBy,
    className: "w-full bg-transparent text-[17px] text-fg outline-hidden placeholder:text-muted",
  };

  return (
    <div className="mt-6">
      <div
        className={cn(
          "group flex flex-col rounded-md border px-3 pb-2 pt-1.5 transition-colors",
          error ? "border-danger" : "border-border-strong focus-within:border-accent-ink",
        )}
      >
        <div className="flex justify-between text-sm">
          <label
            htmlFor={id}
            className={cn("text-muted transition-colors", !error && "group-focus-within:text-accent-ink")}
          >
            {label}
          </label>
          <span
            id={countId}
            aria-live={nearLimit ? "polite" : "off"}
            className={cn("tabular-nums", nearLimit ? "text-warning" : "text-muted")}
          >
            <span className="sr-only">Characters used: </span>
            {value.length}/{maxLength}
          </span>
        </div>
        {isTextArea ? (
          <textarea
            {...fieldProps}
            rows={3}
            placeholder={placeholder ?? "Tell people about yourself"}
            onChange={(event) => handleChange(event.target.value)}
            className={cn(fieldProps.className, "resize-none")}
          />
        ) : (
          <input {...fieldProps} type={type} onChange={(event) => handleChange(event.target.value)} />
        )}
      </div>
      {error && (
        <p id={errorId} className="mt-1.5 text-sm text-danger-ink">
          {error}
        </p>
      )}
      {hint && !error && (
        <p id={hintId} className="mt-1.5 text-sm text-muted">
          {hint}
        </p>
      )}
    </div>
  );
};

export default StyledFormInput;
