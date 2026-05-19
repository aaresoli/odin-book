import * as Dialog from "@radix-ui/react-dialog";
import { AnimatePresence, motion } from "framer-motion";
import { X } from "lucide-react";
import { type ReactNode } from "react";
import { cn } from "../../shared/lib/cn";

export interface ModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  children: ReactNode;
  title?: string;
  description?: string;
  className?: string;
  hideCloseButton?: boolean;
  maxWidth?: string;
}

export const Modal = ({
  open,
  onOpenChange,
  children,
  title,
  description,
  className,
  hideCloseButton = false,
  maxWidth = "max-w-xl",
}: ModalProps) => (
  <Dialog.Root open={open} onOpenChange={onOpenChange}>
    <AnimatePresence>
      {open && (
        <Dialog.Portal forceMount>
          <Dialog.Overlay asChild>
            <motion.div
              key="overlay"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.18 }}
              className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm"
            />
          </Dialog.Overlay>

          <Dialog.Content asChild>
            <motion.div
              key="content"
              initial={{ opacity: 0, scale: 0.96, y: 8 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.97, y: 4 }}
              transition={{ duration: 0.18 }}
              className={cn(
                "fixed left-1/2 top-1/2 z-50 w-[92vw] -translate-x-1/2 -translate-y-1/2",
                "max-h-[88vh] overflow-y-auto rounded-2xl border border-white/10 bg-black",
                "p-4 text-white shadow-2xl focus:outline-none",
                maxWidth,
                className,
              )}
            >
              {title && (
                <Dialog.Title className="text-lg font-bold">{title}</Dialog.Title>
              )}
              {description && (
                <Dialog.Description className="mt-1 text-sm text-gray-secondary">
                  {description}
                </Dialog.Description>
              )}
              {!hideCloseButton && (
                <Dialog.Close asChild>
                  <button
                    type="button"
                    aria-label="Close"
                    className="absolute right-3 top-3 rounded-full p-1.5 text-white/80 transition hover:bg-white/10 focus:outline-none focus:ring-2 focus:ring-btn-blue"
                  >
                    <X size={18} />
                  </button>
                </Dialog.Close>
              )}
              {children}
            </motion.div>
          </Dialog.Content>
        </Dialog.Portal>
      )}
    </AnimatePresence>
  </Dialog.Root>
);
