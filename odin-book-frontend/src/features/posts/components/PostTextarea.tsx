import { forwardRef, useImperativeHandle, useLayoutEffect, useRef, type ComponentPropsWithoutRef } from "react";
import { cn } from "../../../shared/lib/cn";
import { overLimitRange } from "../lib/postLength";

interface PostTextareaProps extends Omit<ComponentPropsWithoutRef<"textarea">, "value"> {
  value: string;
}

/**
 * A post's text field, with everything past the character limit highlighted.
 *
 * A textarea can't style part of its text, so an invisible copy of the text sits right behind it
 * and only its over-limit part has a background. The copy takes the same classes (font, padding,
 * border, wrapping, overflow) and fills the same box. It exists only while the text is too long,
 * so normal typing costs nothing extra. Screen readers get the character counter instead.
 */
const PostTextarea = forwardRef<HTMLTextAreaElement, PostTextareaProps>(
  ({ value, className, onScroll, ...props }, ref) => {
    const textareaRef = useRef<HTMLTextAreaElement>(null);
    const mirrorRef = useRef<HTMLDivElement>(null);
    useImperativeHandle(ref, () => textareaRef.current as HTMLTextAreaElement, []);

    const over = overLimitRange(value);

    const syncScroll = () => {
      if (mirrorRef.current && textareaRef.current) mirrorRef.current.scrollTop = textareaRef.current.scrollTop;
    };
    useLayoutEffect(syncScroll, [value]);

    return (
      <div className="relative">
        {over && (
          <div
            ref={mirrorRef}
            aria-hidden="true"
            // A scrollable box is a tab stop in Chrome unless told otherwise.
            tabIndex={-1}
            // `overflow-auto` is a textarea's default; `className` can still override it.
            className={cn(
              "overflow-auto",
              className,
              "pointer-events-none absolute inset-0 whitespace-pre-wrap wrap-break-word",
            )}
            // Inline, to win over whatever `className` paints: only the highlight is visible.
            style={{
              color: "transparent",
              background: "none",
              borderColor: "transparent",
              resize: "none",
              scrollbarColor: "transparent transparent",
              textRendering: "auto",
            }}
          >
            {value.slice(0, over.start)}
            <mark className="bg-danger-soft text-transparent">{value.slice(over.start, over.end)}</mark>
            {/* The line break keeps a trailing empty line, which a textarea shows and a div doesn't. */}
            {`${value.slice(over.end)}\n`}
          </div>
        )}
        <textarea
          ref={textareaRef}
          value={value}
          onScroll={(event) => {
            syncScroll();
            onScroll?.(event);
          }}
          className={cn("relative block", className)}
          {...props}
        />
      </div>
    );
  },
);
PostTextarea.displayName = "PostTextarea";

export default PostTextarea;
