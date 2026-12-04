import type { HTMLAttributes, ReactNode } from "react";
import { tabIds } from "./tabIds";

interface TabPanelProps extends Omit<HTMLAttributes<HTMLDivElement>, "id" | "role"> {
  /** `useId()` of the tab set; its triggers get `{...tabTriggerProps(base, value)}`. */
  base: string;
  value: string;
  children: ReactNode;
}

/**
 * The active tab's panel (see `Tabs`). Only the active panel is rendered. (Radix
 * `Tabs.Content` wrapped content in `Presence`, which forced a style recalculation on every
 * mount on the critical path of the home, profile and notifications pages.)
 */
export function TabPanel({ base, value, children, tabIndex = 0, ...rest }: TabPanelProps) {
  const ids = tabIds(base, value);
  return (
    <div {...rest} role="tabpanel" id={ids.panel} aria-labelledby={ids.tab} data-state="active" tabIndex={tabIndex}>
      {children}
    </div>
  );
}
