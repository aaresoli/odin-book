/** Ids linking a `Tabs.Trigger` to a `TabPanel` (`aria-controls` / `aria-labelledby`). */
export const tabIds = (base: string, value: string) => ({
  tab: `${base}-tab-${value}`,
  panel: `${base}-panel-${value}`,
});

/** Props for the `Tabs.Trigger` of a `TabPanel`. */
export const tabTriggerProps = (base: string, value: string) => {
  const ids = tabIds(base, value);
  return { id: ids.tab, "aria-controls": ids.panel };
};
