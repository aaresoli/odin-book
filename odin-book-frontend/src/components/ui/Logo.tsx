import { cn } from "../../shared/lib/cn";

interface LogoMarkProps {
  /** Pixel size (square). */
  size?: number;
  className?: string;
  /** Accessible name; omit when a visible wordmark or label sits next to it. */
  title?: string;
}

/**
 * The Odin Book mark: a raven perched on an open book, on a gold disc.
 * Colours come from the accent tokens so a rebrand only touches index.css.
 * (Static copies live in public/logo.svg and the generated PNG icons.)
 */
export const LogoMark = ({ size = 32, className, title }: LogoMarkProps) => (
  <svg
    viewBox="0 0 64 64"
    width={size}
    height={size}
    className={cn("shrink-0", className)}
    role={title ? "img" : undefined}
    aria-label={title}
    aria-hidden={title ? undefined : true}
    focusable="false"
  >
    <circle cx="32" cy="32" r="32" className="fill-accent" />
    <g className="fill-accent-fg">
      <path d="M30.5 50V30C25 24.6 17.6 21.4 9 20.6c.9 7.3 1.6 14.6 2.4 21.9 7.3.3 13.7 2.8 19.1 7.5Z" />
      <path d="M33.5 50V30c5.5-5.4 12.9-8.6 21.5-9.4-.9 7.3-1.6 14.6-2.4 21.9-7.3.3-13.7 2.8-19.1 7.5Z" />
      <path d="M34.2 10.5c3.4 0 6 2.7 6 6.1 0 2.3-1.3 4.3-3.2 5.3L32 28l-4.4-6.6c-.6-.8-1-1.7-1.2-2.6l-6.9-1.3 7.3-2.3c.9-2.8 3.9-4.7 7.4-4.7Z" />
    </g>
    <circle cx="35.4" cy="15.8" r="1.25" className="fill-accent" />
  </svg>
);

interface WordmarkProps {
  className?: string;
  markSize?: number;
  /** Hide the text below `xl` etc. by passing classes; the mark stays. */
  textClassName?: string;
}

/** Mark + "Odin Book" set in tight, heavy Inter. */
export const Wordmark = ({ className, markSize = 32, textClassName }: WordmarkProps) => (
  <span className={cn("inline-flex items-center gap-2.5", className)}>
    <LogoMark size={markSize} />
    <span className={cn("text-[22px] font-extrabold leading-none tracking-[-0.04em] text-fg", textClassName)}>
      Odin Book
    </span>
  </span>
);

export default LogoMark;
