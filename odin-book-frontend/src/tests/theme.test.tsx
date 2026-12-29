/// <reference types="node" />
import fs from "node:fs";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { getTheme, installThemeSync, setTheme, THEME_STORAGE_KEY, useResolvedTheme } from "../shared/lib/theme";
import Settings from "../pages/Settings";
import { AuthProvider } from "../features/auth/context/AuthProvider";
import { queryKeys } from "../shared/api/queryKeys";
import { regularUser, TOKEN_KEY } from "./mocks/fixtures";
import { renderWithProviders } from "./utils";

const root = document.documentElement;
const frontend = path.resolve(import.meta.dirname, "../..");
const read = (file: string) => fs.readFileSync(path.join(frontend, file), "utf8");

/** The theme parts of the real index.html. */
const headTags = [...read("index.html").matchAll(/<meta name="(?:theme-color|color-scheme)"[^>]*>/g)]
  .map((match) => match[0])
  .join("");
const themeColors = () =>
  [...document.querySelectorAll<HTMLMetaElement>('meta[name="theme-color"]')].map((m) => m.content);
const colorScheme = () => document.querySelector<HTMLMetaElement>('meta[name="color-scheme"]')?.content;
const page = () => ({ theme: root.dataset.theme, themeColors: themeColors(), colorScheme: colorScheme() });

const pages = {
  system: { theme: undefined, themeColors: ["#ffffff", "#000000"], colorScheme: "dark light" },
  light: { theme: "light", themeColors: ["#ffffff", "#ffffff"], colorScheme: "light" },
  dark: { theme: "dark", themeColors: ["#000000", "#000000"], colorScheme: "dark" },
};

const blockStorage = () => {
  const blocked = () => {
    throw new DOMException("blocked", "SecurityError");
  };
  vi.spyOn(Storage.prototype, "getItem").mockImplementation(blocked);
  vi.spyOn(Storage.prototype, "setItem").mockImplementation(blocked);
  vi.spyOn(Storage.prototype, "removeItem").mockImplementation(blocked);
};

beforeEach(() => {
  document.head.innerHTML = headTags;
  delete root.dataset.theme;
});
afterEach(() => {
  vi.restoreAllMocks();
  act(() => setTheme("system"));
});

describe("public/theme.js", () => {
  const source = read("public/theme.js");
  // eslint-disable-next-line @typescript-eslint/no-implied-eval, @typescript-eslint/no-unsafe-call -- runs the shipped file
  const run = () => void new Function(source)();

  it("is a small blocking script in <head>", () => {
    expect(source.length).toBeLessThan(500);
    expect(read("index.html").split("</head>")[0]).toContain('<script src="/theme.js"></script>');
  });

  it.each(["light", "dark"] as const)("applies a saved %s choice exactly as the app does", (theme) => {
    localStorage.setItem(THEME_STORAGE_KEY, theme);
    run();
    expect(page()).toEqual(pages[theme]);
  });

  it("leaves the page to the system without a choice, with an unknown one, or without storage", () => {
    run();
    expect(page()).toEqual(pages.system);
    localStorage.setItem(THEME_STORAGE_KEY, "sepia");
    run();
    expect(page()).toEqual(pages.system);
    blockStorage();
    run();
    expect(page()).toEqual(pages.system);
  });
});

describe("theme", () => {
  it("applies and saves each choice, and System undoes it", () => {
    for (const theme of ["light", "dark"] as const) {
      setTheme(theme);
      expect(page()).toEqual(pages[theme]);
      expect(localStorage.getItem(THEME_STORAGE_KEY)).toBe(theme);
    }
    setTheme("system");
    expect(page()).toEqual(pages.system);
    expect(localStorage.getItem(THEME_STORAGE_KEY)).toBeNull();
  });

  it("follows other tabs", () => {
    const uninstall = installThemeSync();
    const fromOtherTab = (key: string | null) => window.dispatchEvent(new StorageEvent("storage", { key }));
    localStorage.setItem(THEME_STORAGE_KEY, "light");
    fromOtherTab("something-else");
    expect(root.dataset.theme).toBeUndefined();
    fromOtherTab(THEME_STORAGE_KEY);
    expect(page()).toEqual(pages.light);
    localStorage.clear();
    fromOtherTab(null);
    expect(page()).toEqual(pages.system);
    uninstall();
  });

  it("keeps the choice in this tab when storage is blocked", () => {
    blockStorage();
    setTheme("light");
    expect(getTheme()).toBe("light");
    expect(page()).toEqual(pages.light);
    setTheme("system");
    expect(getTheme()).toBe("system");
  });

  it("resolves System with the system's scheme, live", () => {
    let systemChanged = (_event: { matches: boolean }) => {};
    vi.spyOn(window, "matchMedia").mockImplementation(
      (media) =>
        ({
          media,
          matches: false,
          addEventListener: (_type: string, listener: typeof systemChanged) => (systemChanged = listener),
        }) as unknown as MediaQueryList,
    );
    const Resolved = () => <output>{useResolvedTheme()}</output>;
    render(<Resolved />);
    expect(screen.getByRole("status")).toHaveTextContent("dark");
    act(() => systemChanged({ matches: true }));
    expect(screen.getByRole("status")).toHaveTextContent("light");
    act(() => setTheme("dark"));
    expect(screen.getByRole("status")).toHaveTextContent("dark");
  });

  it("is chosen in Settings, also from another tab", async () => {
    localStorage.setItem(TOKEN_KEY, "test-token");
    const uninstall = installThemeSync();
    const { queryClient } = renderWithProviders(
      <AuthProvider>
        <Settings />
      </AuthProvider>,
      { initialEntries: ["/settings"] },
    );
    act(() => void queryClient.setQueryData(queryKeys.auth.me, regularUser));
    const group = await screen.findByRole("group", { name: "Theme" });
    expect(group).toHaveAccessibleDescription(/follows your device/);
    expect(screen.getByRole("radio", { name: "System" })).toBeChecked();
    await userEvent.setup().click(screen.getByRole("radio", { name: "Light" }));
    expect(screen.getByRole("radio", { name: "Light" })).toBeChecked();
    expect(root.dataset.theme).toBe("light");
    localStorage.setItem(THEME_STORAGE_KEY, "dark");
    act(() => void window.dispatchEvent(new StorageEvent("storage", { key: THEME_STORAGE_KEY })));
    expect(screen.getByRole("radio", { name: "Dark" })).toBeChecked();
    uninstall();
  });
});
