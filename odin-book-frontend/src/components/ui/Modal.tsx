import { useState, type ReactNode, type RefObject } from "react";
import type { DialogContentProps } from "@radix-ui/react-dialog";
import { modalModule } from "./lazyModules";
import { useLazyModule } from "./useLazyModule";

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

/**
 * Accessible dialog (`ModalView`, Radix Dialog). Radix and its focus/scroll-lock helpers stay
 * off the first page load: the view loads when the browser is idle, or when a dialog opens
 * before then (it appears as soon as the code arrives). A closed modal renders nothing either way.
 */
export const Modal = (props: ModalProps) => {
  const View = useLazyModule(modalModule, props.open);
  // Mount the Radix dialog from its first opening on (it then animates closing and returns
  // focus): never-opened dialogs, such as each post's confirm dialog, stay empty.
  const [opened, setOpened] = useState(props.open);
  if (props.open && !opened) setOpened(true);
  // eslint-disable-next-line react-hooks/static-components -- `View` is one stable component, read from a module store
  return View && opened ? <View {...props} /> : null;
};

export default Modal;
