import {
  createContext,
  useContext,
  type ButtonHTMLAttributes,
  type HTMLAttributes,
  type MouseEvent,
  type ReactNode,
} from "react";

/**
 * A horizontal tab list with the WAI-ARIA tabs keyboard model, in place of Radix Tabs (whose
 * roving-focus and collection machinery sat in the entry bundle and the first render of the
 * home, profile and notifications pages). Same API as the parts the app used: `Root` (`value`,
 * `onValueChange`, `activationMode`), `List`, `Trigger`; panels are `TabPanel`.
 *
 * - The selected tab is the list's only tab stop; ←/→ move focus (wrapping), Home/End jump.
 * - `automatic` (default) selects a tab when it receives focus; `manual` on Enter/Space.
 * - A primary-button press selects, as in Radix.
 */
type ActivationMode = "automatic" | "manual";

interface TabsContextValue {
  value: string;
  onValueChange: (value: string) => void;
  activationMode: ActivationMode;
}

const TabsContext = createContext<TabsContextValue | null>(null);

const useTabs = (): TabsContextValue => {
  const context = useContext(TabsContext);
  if (!context) throw new Error("Tabs parts must be rendered inside <Tabs.Root>");
  return context;
};

interface RootProps extends Omit<HTMLAttributes<HTMLDivElement>, "onChange"> {
  value: string;
  onValueChange: (value: string) => void;
  activationMode?: ActivationMode;
  children: ReactNode;
}

export function Root({ value, onValueChange, activationMode = "automatic", children, ...rest }: RootProps) {
  return (
    <TabsContext.Provider value={{ value, onValueChange, activationMode }}>
      <div data-orientation="horizontal" {...rest}>
        {children}
      </div>
    </TabsContext.Provider>
  );
}

const MOVES: Record<string, (index: number, count: number) => number> = {
  ArrowRight: (index, count) => (index + 1) % count,
  ArrowLeft: (index, count) => (index - 1 + count) % count,
  Home: () => 0,
  End: (_index, count) => count - 1,
};

export function List({ children, ...rest }: HTMLAttributes<HTMLDivElement>) {
  return (
    <div role="tablist" aria-orientation="horizontal" data-orientation="horizontal" {...rest}>
      {children}
    </div>
  );
}

/** Moves focus between the tabs of the list containing `tab` (←/→ wrap, Home/End). */
const moveFocus = (tab: HTMLElement, key: string): boolean => {
  const move = MOVES[key];
  const list = tab.closest('[role="tablist"]');
  if (!move || !list) return false;
  const tabs = [...list.querySelectorAll<HTMLElement>('[role="tab"]:not([disabled])')];
  const current = tabs.indexOf(tab);
  if (current === -1) return false;
  tabs[move(current, tabs.length)].focus();
  return true;
};

interface TriggerProps extends Omit<ButtonHTMLAttributes<HTMLButtonElement>, "value"> {
  value: string;
}

export function Trigger({ value, disabled, onMouseDown, onKeyDown, onFocus, children, ...rest }: TriggerProps) {
  const tabs = useTabs();
  const selected = tabs.value === value;
  return (
    <button
      type="button"
      role="tab"
      aria-selected={selected}
      data-state={selected ? "active" : "inactive"}
      data-orientation="horizontal"
      disabled={disabled}
      tabIndex={selected ? 0 : -1}
      {...rest}
      onMouseDown={(event: MouseEvent<HTMLButtonElement>) => {
        onMouseDown?.(event);
        if (event.defaultPrevented) return;
        // Like Radix: select on a primary press; other presses don't move focus either.
        if (!disabled && event.button === 0 && !event.ctrlKey) tabs.onValueChange(value);
        else event.preventDefault();
      }}
      onKeyDown={(event) => {
        onKeyDown?.(event);
        if (event.defaultPrevented) return;
        if (event.key === "Enter" || event.key === " ") {
          tabs.onValueChange(value);
          return;
        }
        if (event.altKey || event.ctrlKey || event.metaKey) return;
        if (moveFocus(event.currentTarget, event.key)) event.preventDefault();
      }}
      onFocus={(event) => {
        onFocus?.(event);
        if (!selected && !disabled && tabs.activationMode === "automatic") tabs.onValueChange(value);
      }}
    >
      {children}
    </button>
  );
}
