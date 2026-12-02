import { act, renderHook } from "@testing-library/react";
import type { ReactNode } from "react";
import { MemoryRouter, useLocation } from "react-router-dom";
import { COMPONENT_ROUTER_FUTURE } from "../app/routerFuture";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import useKeyboardShortcuts, {
  SHORTCUTS_STORAGE_KEY,
  SHORTCUT_PREFIX_TIMEOUT_MS,
  setShortcutsEnabled,
} from "../hooks/useKeyboardShortcuts";

const openComposer = vi.fn();

vi.mock("../features/posts/context/ComposerContext", () => ({
  useComposer: () => ({ open: openComposer }),
}));
vi.mock("../features/auth/context/useAuth", () => ({
  default: () => ({ user: { handler: "demo" } }),
}));

const wrapper = ({ children }: { children: ReactNode }) => (
  <MemoryRouter initialEntries={["/home"]} future={COMPONENT_ROUTER_FUTURE}>{children}</MemoryRouter>
);

const useHarness = () => {
  const shortcuts = useKeyboardShortcuts();
  const location = useLocation();
  return { ...shortcuts, pathname: location.pathname };
};

const press = (key: string) => {
  act(() => {
    window.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true }));
  });
};

describe("useKeyboardShortcuts", () => {
  beforeEach(() => {
    localStorage.removeItem(SHORTCUTS_STORAGE_KEY);
    openComposer.mockReset();
  });
  afterEach(() => {
    vi.useRealTimers();
    document.body.innerHTML = "";
  });

  it("'g' then 'n' goes to Notifications instead of opening the composer", () => {
    const { result } = renderHook(useHarness, { wrapper });
    press("g");
    press("n");
    expect(result.current.pathname).toBe("/notifications");
    expect(openComposer).not.toHaveBeenCalled();
  });

  it("'n' alone opens the composer", () => {
    renderHook(useHarness, { wrapper });
    press("n");
    expect(openComposer).toHaveBeenCalledTimes(1);
  });

  it("the 'g' prefix expires", () => {
    vi.useFakeTimers();
    const { result } = renderHook(useHarness, { wrapper });
    press("g");
    act(() => {
      vi.advanceTimersByTime(SHORTCUT_PREFIX_TIMEOUT_MS + 10);
    });
    press("e");
    expect(result.current.pathname).toBe("/home");
  });

  it("'?' opens the help sheet", () => {
    const { result } = renderHook(useHarness, { wrapper });
    expect(result.current.helpOpen).toBe(false);
    press("?");
    expect(result.current.helpOpen).toBe(true);
  });

  it("does nothing while a dialog is open", () => {
    const dialog = document.createElement("div");
    dialog.setAttribute("role", "dialog");
    dialog.setAttribute("data-state", "open");
    document.body.appendChild(dialog);
    const { result } = renderHook(useHarness, { wrapper });
    press("n");
    press("g");
    press("h");
    expect(openComposer).not.toHaveBeenCalled();
    expect(result.current.pathname).toBe("/home");
  });

  it("can be switched off and the choice persists", () => {
    const { result } = renderHook(useHarness, { wrapper });
    act(() => setShortcutsEnabled(false));
    expect(localStorage.getItem(SHORTCUTS_STORAGE_KEY)).toBe("off");
    expect(result.current.enabled).toBe(false);
    press("n");
    press("?");
    expect(openComposer).not.toHaveBeenCalled();
    expect(result.current.helpOpen).toBe(false);
    act(() => setShortcutsEnabled(true));
    press("n");
    expect(openComposer).toHaveBeenCalledTimes(1);
  });
});
