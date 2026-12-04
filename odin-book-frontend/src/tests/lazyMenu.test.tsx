import { describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

// The setup file preloads the menu; a fresh module graph gives a LazyMenu whose Radix half has
// not loaded yet, as on a cold page load.
const freshLazyMenu = async () => {
  vi.resetModules();
  return (await import("../components/ui/LazyMenu")).LazyMenu;
};

describe("LazyMenu", () => {
  it("opens on a click made before the menu code has loaded", async () => {
    const LazyMenu = await freshLazyMenu();
    const onSelect = vi.fn();
    const user = userEvent.setup();
    render(
      <LazyMenu contentProps={{ align: "end" }} trigger={<button type="button">Options</button>}>
        {(Menu) => <Menu.Item onSelect={onSelect}>Copy link</Menu.Item>}
      </LazyMenu>,
    );

    const trigger = screen.getByRole("button", { name: "Options" });
    expect(trigger).toHaveAttribute("aria-haspopup", "menu");
    // A press before the code arrived (no hover first, which would start loading it).
    fireEvent.pointerDown(trigger, { button: 0 });

    await user.click(await screen.findByRole("menuitem", { name: "Copy link" }));
    expect(onSelect).toHaveBeenCalledTimes(1);
  });

  it("opens from the keyboard before the menu code has loaded", async () => {
    const LazyMenu = await freshLazyMenu();
    render(
      <LazyMenu contentProps={{}} trigger={<button type="button">Options</button>}>
        {(Menu) => <Menu.Item>Report</Menu.Item>}
      </LazyMenu>,
    );

    const trigger = screen.getByRole("button", { name: "Options" });
    fireEvent.keyDown(trigger, { key: "Enter" });
    expect(await screen.findByRole("menuitem", { name: "Report" })).toBeInTheDocument();
  });

  it("keeps keyboard focus on the trigger when the code arrives, and returns it on close", async () => {
    const LazyMenu = await freshLazyMenu();
    const { loadMenu } = await import("../components/ui/lazyMenuLoader");
    const user = userEvent.setup();
    render(
      <LazyMenu contentProps={{}} trigger={<button type="button">Options</button>}>
        {(Menu) => <Menu.Item>Report</Menu.Item>}
      </LazyMenu>,
    );

    act(() => screen.getByRole("button", { name: "Options" }).focus()); // starts loading
    await act(async () => void (await loadMenu()));
    expect(screen.getByRole("button", { name: "Options" })).toHaveFocus();
    await user.keyboard("{Enter}");
    expect(await screen.findByRole("menuitem", { name: "Report" })).toBeInTheDocument();
    await user.keyboard("{Escape}");
    await vi.waitFor(() => expect(screen.queryByRole("menuitem")).not.toBeInTheDocument());
    expect(screen.getByRole("button", { name: "Options" })).toHaveFocus();
  });

  it("mounts no Radix menu for a closed trigger once the code has loaded", async () => {
    const LazyMenu = await freshLazyMenu();
    const { loadMenu } = await import("../components/ui/lazyMenuLoader");
    await loadMenu();
    render(
      <LazyMenu contentProps={{}} trigger={<button type="button">Options</button>}>
        {(Menu) => <Menu.Item>Report</Menu.Item>}
      </LazyMenu>,
    );
    const trigger = screen.getByRole("button", { name: "Options" });
    expect(trigger).not.toHaveAttribute("data-state"); // the plain trigger, not Radix's
    fireEvent.pointerDown(trigger, { button: 0 });
    expect(await screen.findByRole("menuitem", { name: "Report" })).toBeInTheDocument();
  });
});
