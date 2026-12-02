import { MAX_POST_LENGTH } from "@shared/schemas/common";
import { cn } from "../../../shared/lib/cn";

/** Characters left before the warning colour and the live announcement kick in. */
export const WARN_REMAINING = 20;

interface CharacterCounterProps {
  length: number;
  max?: number;
  id?: string;
}

/**
 * Progress ring + remaining count (UX-32): accent while typing, amber in the last 20 characters,
 * red (with a negative count) past the limit. The text is a polite live region only near the
 * limit, so screen readers aren't told about every keystroke (UX-26).
 */
const CharacterCounter = ({ length, max = MAX_POST_LENGTH, id }: CharacterCounterProps) => {
  const remaining = max - length;
  const over = remaining < 0;
  const warn = !over && remaining <= WARN_REMAINING;
  const radius = 9;
  const circumference = 2 * Math.PI * radius;
  const progress = Math.min(1, length / max);
  const tone = over ? "text-danger" : warn ? "text-warning" : "text-accent";

  return (
    <div className="flex items-center gap-2">
      <span
        id={id}
        aria-live={warn || over ? "polite" : "off"}
        className={cn("min-w-[2ch] text-right text-sm tabular-nums", over ? "text-danger" : warn ? "text-warning" : "sr-only")}
      >
        {over
          ? `${remaining}`
          : warn
            ? `${remaining}`
            : `${remaining} characters remaining`}
        <span className="sr-only">{over ? " characters over the limit" : warn ? " characters remaining" : ""}</span>
      </span>
      {length > 0 && (
        <svg width={24} height={24} viewBox="0 0 24 24" aria-hidden="true" className={cn("-rotate-90", tone)}>
          <circle cx="12" cy="12" r={radius} fill="none" stroke="currentColor" strokeOpacity={0.2} strokeWidth={2.5} />
          <circle
            cx="12"
            cy="12"
            r={radius}
            fill="none"
            stroke="currentColor"
            strokeWidth={2.5}
            strokeDasharray={circumference}
            strokeDashoffset={circumference * (1 - progress)}
            strokeLinecap="round"
          />
        </svg>
      )}
    </div>
  );
};

export default CharacterCounter;
