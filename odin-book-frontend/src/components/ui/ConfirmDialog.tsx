import { useRef, type ReactNode, type RefObject } from "react";
import { Button } from "./Button";
import { Modal } from "./Modal";

export interface ConfirmDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  description?: string;
  /** Extra content under the description (e.g. a reason picker). */
  children?: ReactNode;
  confirmLabel: string;
  cancelLabel?: string;
  /** `danger` for destructive actions (delete, block). */
  tone?: "danger" | "primary";
  loading?: boolean;
  onConfirm: () => void;
  /** Element to focus on close. Defaults to whatever had focus when the dialog opened. */
  returnFocusRef?: RefObject<HTMLElement | null>;
}

/**
 * Confirmation for destructive or safety actions (`role="alertdialog"`).
 * Focus starts on Cancel so Enter never destroys anything by accident.
 */
export const ConfirmDialog = ({
  open,
  onOpenChange,
  title,
  description,
  children,
  confirmLabel,
  cancelLabel = "Cancel",
  tone = "danger",
  loading = false,
  onConfirm,
  returnFocusRef,
}: ConfirmDialogProps) => {
  const cancelRef = useRef<HTMLButtonElement>(null);
  return (
    <Modal
      open={open}
      onOpenChange={onOpenChange}
      title={title}
      description={description}
      role="alertdialog"
      hideCloseButton
      mobile="center"
      maxWidth="sm:max-w-sm"
      initialFocusRef={cancelRef}
      returnFocusRef={returnFocusRef}
    >
      {children && <div className="mt-4">{children}</div>}
      <div className="mt-6 flex flex-col gap-3">
        <Button
          variant={tone === "danger" ? "danger" : "primary"}
          size="lg"
          block
          loading={loading}
          onClick={onConfirm}
        >
          {confirmLabel}
        </Button>
        <Button ref={cancelRef} variant="secondary" size="lg" block onClick={() => onOpenChange(false)}>
          {cancelLabel}
        </Button>
      </div>
    </Modal>
  );
};

export default ConfirmDialog;
