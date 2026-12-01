import * as Dialog from "@radix-ui/react-dialog";
import { X } from "lucide-react";
import { useRef, type ReactNode, type RefObject } from "react";
import { cn } from "../../shared/lib/cn";

type DialogContentProps = Dialog.DialogContentProps;

export interface ModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  children: ReactNode;
  /** Accessible name; always rendered (visually hidden with `hideTitle`). */
  title: string;
  description?: string;
  hideTitle?: boolean;
  className?: string;
  hideCloseButton?: boolean;
  /** Tailwind max-width class used from the `sm` breakpoint up. */
  maxWidth?: string;
  /**
   * Phone layout (< 640px): `sheet` docks to the bottom edge, `fullscreen`
   * takes the whole viewport (composer-style), `center` stays a card.
   */
  mobile?: "sheet" | "fullscreen" | "center";
  /** Element to focus on open. Defaults to the first text field, then the first control. */
  initialFocusRef?: RefObject<HTMLElement | null>;
  /** Element to focus on close. Defaults to whatever had focus when the dialog opened. */
  returnFocusRef?: RefObject<HTMLElement | null>;
  /** Extra controls rendered in the header row, left of the close button (e.g. a Save button). */
  headerActions?: ReactNode;
  role?: "dialog" | "alertdialog";
  onEscapeKeyDown?: DialogContentProps["onEscapeKeyDown"];
  onInteractOutside?: DialogContentProps["onInteractOutside"];
}

const FIELD_SELECTOR =
  "[data-autofocus], textarea:not([disabled]), input:not([type=hidden]):not([disabled]), select:not([disabled])";
const FOCUSABLE_SELECTOR =
  'a[href], button:not([disabled]):not([data-modal-close]), [tabindex]:not([tabindex="-1"])';

const mobileClasses: Record<NonNullable<ModalProps["mobile"]>, string> = {
  sheet:
    "inset-x-0 bottom-0 max-h-[calc(100dvh-var(--safe-top)-1.5rem)] rounded-t-2xl pb-[calc(1rem+var(--safe-bottom))] data-[state=open]:animate-sheet-in data-[state=closed]:animate-sheet-out",
  fullscreen:
    "inset-0 h-[100dvh] max-h-[100dvh] rounded-none pt-[calc(1rem+var(--safe-top))] pb-[calc(1rem+var(--safe-bottom))] data-[state=open]:animate-sheet-in data-[state=closed]:animate-sheet-out",
  center:
    "inset-x-3 top-1/2 max-h-[calc(100dvh-2rem)] -translate-y-1/2 rounded-2xl data-[state=open]:animate-dialog-in data-[state=closed]:animate-dialog-out",
};

/**
 * Accessible dialog built on Radix Dialog.
 * - Centred with transforms; open/close animations use the individual
 *   `scale`/`translate` CSS properties so they never fight the centring.
 * - Moves focus into the first field (not the Close button) and restores it
 *   to the opener on close.
 */
export const Modal = ({
  open,
  onOpenChange,
  children,
  title,
  description,
  hideTitle = false,
  className,
  hideCloseButton = false,
  maxWidth = "sm:max-w-xl",
  mobile = "sheet",
  initialFocusRef,
  returnFocusRef,
  headerActions,
  role = "dialog",
  onEscapeKeyDown,
  onInteractOutside,
}: ModalProps) => {
  const openerRef = useRef<HTMLElement | null>(null);
  const contentRef = useRef<HTMLDivElement | null>(null);
  const smMaxWidth = maxWidth.startsWith("sm:") ? maxWidth : `sm:${maxWidth}`;

  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-overlay bg-black/70 backdrop-blur-sm data-[state=closed]:animate-fade-out data-[state=open]:animate-fade-in" />
        <Dialog.Content
          ref={contentRef}
          role={role}
          // Radix warns when no Description is linked; opt out explicitly.
          {...(description ? {} : { "aria-describedby": undefined })}
          onOpenAutoFocus={(event) => {
            openerRef.current =
              document.activeElement instanceof HTMLElement ? document.activeElement : null;
            event.preventDefault();
            const root = contentRef.current;
            const target =
              initialFocusRef?.current ??
              root?.querySelector<HTMLElement>(FIELD_SELECTOR) ??
              root?.querySelector<HTMLElement>(FOCUSABLE_SELECTOR) ??
              root;
            target?.focus({ preventScroll: true });
          }}
          onCloseAutoFocus={(event) => {
            const target = returnFocusRef?.current ?? openerRef.current;
            if (target && target.isConnected && target !== document.body) {
              event.preventDefault();
              target.focus({ preventScroll: true });
            }
          }}
          onEscapeKeyDown={onEscapeKeyDown}
          onInteractOutside={onInteractOutside}
          className={cn(
            "fixed z-overlay flex w-full flex-col overflow-y-auto overscroll-contain border border-border bg-black p-4 text-fg shadow-elevated outline-none",
            mobileClasses[mobile],
            "sm:inset-auto sm:left-1/2 sm:top-1/2 sm:h-auto sm:max-h-[88vh] sm:w-[92vw] sm:-translate-x-1/2 sm:-translate-y-1/2 sm:rounded-2xl sm:p-5",
            "sm:data-[state=open]:animate-dialog-in sm:data-[state=closed]:animate-dialog-out",
            smMaxWidth,
            className,
          )}
          tabIndex={-1}
        >
          <div className="flex min-h-9 items-start gap-3">
            <div className="min-w-0 flex-1">
              <Dialog.Title
                className={cn("text-xl font-bold leading-9 text-fg", hideTitle && "sr-only")}
              >
                {title}
              </Dialog.Title>
              {description && (
                <Dialog.Description className="text-sm text-muted">{description}</Dialog.Description>
              )}
            </div>
            {headerActions}
            {!hideCloseButton && (
              <Dialog.Close asChild>
                <button
                  type="button"
                  aria-label="Close"
                  data-modal-close=""
                  className="-mr-1 grid h-9 w-9 shrink-0 place-items-center rounded-full text-fg transition-colors hover:bg-white/10"
                >
                  <X size={20} aria-hidden="true" />
                </button>
              </Dialog.Close>
            )}
          </div>
          {children}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
};

export default Modal;
