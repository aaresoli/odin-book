import * as DropdownMenu from "@radix-ui/react-dropdown-menu";
import type { LazyMenuViewProps } from "./LazyMenu";

/** The Radix half of {@link LazyMenu}, loaded on demand (with floating-ui and the popper). */
export default function DropdownMenuView({
  trigger,
  children,
  open,
  onOpenChange,
  modal,
  contentProps,
}: LazyMenuViewProps) {
  return (
    <DropdownMenu.Root modal={modal} open={open} onOpenChange={onOpenChange}>
      <DropdownMenu.Trigger asChild>{trigger}</DropdownMenu.Trigger>
      <DropdownMenu.Portal>
        <DropdownMenu.Content {...contentProps}>{children(DropdownMenu)}</DropdownMenu.Content>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>
  );
}
