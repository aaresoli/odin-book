import {
  cloneElement,
  useEffect,
  useState,
  type KeyboardEvent,
  type MouseEvent,
  type PointerEvent,
  type ReactElement,
  type ReactNode,
} from "react";
import type * as DropdownMenu from "@radix-ui/react-dropdown-menu";
import { getMenuView, loadMenu, preloadMenuWhenIdle } from "./lazyMenuLoader";

export type MenuParts = typeof DropdownMenu;

export interface LazyMenuViewProps {
  trigger: ReactElement;
  children: (menu: MenuParts) => ReactNode;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  modal?: boolean;
  contentProps: DropdownMenu.DropdownMenuContentProps;
}

type TriggerProps = {
  onClick?: (event: MouseEvent<HTMLElement>) => void;
  onPointerDown?: (event: PointerEvent<HTMLElement>) => void;
  onKeyDown?: (event: KeyboardEvent<HTMLElement>) => void;
  onPointerEnter?: () => void;
  onFocus?: () => void;
  "aria-haspopup"?: "menu";
  "aria-expanded"?: boolean;
};

const OPEN_KEYS = new Set(["Enter", " ", "ArrowDown"]);

interface LazyMenuProps {
  /** The trigger button (a single element that forwards its ref and props, like `IconButton`). */
  trigger: ReactElement<TriggerProps>;
  /** Menu items, built from the Radix parts once they load. */
  children: (menu: MenuParts) => ReactNode;
  modal?: boolean;
  /** Props for `DropdownMenu.Content` (alignment, classes, `loop`…). */
  contentProps: DropdownMenu.DropdownMenuContentProps;
}

/**
 * A Radix dropdown menu whose code (Radix menu + floating-ui, ~120 KB) stays off the first page
 * load, and whose Radix parts only mount for a menu someone opens: a closed menu is just its
 * trigger button, so a feed of posts never mounts dozens of Radix roots and popper anchors (on
 * load, when the code arrives, or when rows render on navigation). The menu module loads on
 * intent (hover, focus) or when the browser is idle; a click or Enter/Space/↓ opens the menu,
 * as soon as the code has arrived if it hasn't yet. From its first opening on it is the plain
 * Radix menu (arrow keys, Escape, focus return to the trigger).
 */
export function LazyMenu({ trigger, children, modal, contentProps }: LazyMenuProps) {
  const [open, setOpen] = useState(false);
  // Set on the first open; the Radix menu stays mounted afterwards (Radix returns focus to it).
  const [activated, setActivated] = useState(false);
  const [View, setView] = useState(getMenuView);

  useEffect(() => {
    preloadMenuWhenIdle();
  }, []);

  useEffect(() => {
    if (!activated || View) return;
    let active = true;
    loadMenu().then(
      (loaded) => active && setView(() => loaded),
      () => {
        if (!active) return;
        setOpen(false);
        setActivated(false);
      },
    );
    return () => {
      active = false;
    };
  }, [activated, View]);

  if (activated && View) {
    return (
      <View trigger={trigger} open={open} onOpenChange={setOpen} modal={modal} contentProps={contentProps}>
        {children}
      </View>
    );
  }

  const openMenu = () => {
    setOpen(true);
    setActivated(true);
  };
  return cloneElement(trigger, {
    "aria-haspopup": "menu",
    "aria-expanded": false,
    onPointerEnter: () => void loadMenu().catch(() => undefined),
    onFocus: () => void loadMenu().catch(() => undefined),
    // Like Radix, open on press; click covers presses without pointer events (e.g. assistive tech).
    onPointerDown: (event) => {
      if (event.button !== 0 || event.ctrlKey) return;
      event.preventDefault();
      openMenu();
    },
    onClick: (event) => {
      event.preventDefault();
      event.stopPropagation();
      openMenu();
    },
    onKeyDown: (event) => {
      if (!OPEN_KEYS.has(event.key)) return;
      event.preventDefault();
      openMenu();
    },
  });
}
