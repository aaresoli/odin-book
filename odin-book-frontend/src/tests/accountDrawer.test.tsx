import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { AccountDrawer } from "../components/MobileNav";
import AuthContext, { type AuthContextValue } from "../features/auth/context/AuthContext";
import { renderWithProviders } from "./utils";

// A real context, not a module mock: the drawer view is preloaded by the test setup.
const auth = {
  user: { id: "u1", handler: "maya", username: "Maya", avatar: null },
  logout: vi.fn(),
} as unknown as AuthContextValue;

describe("AccountDrawer (lazy Radix dialog)", () => {
  it("opens from the avatar button, closes on Escape and returns focus to it", async () => {
    const user = userEvent.setup();
    renderWithProviders(
      <AuthContext.Provider value={auth}>
        <AccountDrawer />
      </AuthContext.Provider>,
    );
    const trigger = screen.getByRole("button", { name: "Account menu" });
    expect(trigger).toHaveAttribute("aria-haspopup", "dialog");
    expect(trigger).toHaveAttribute("aria-expanded", "false");

    await user.click(trigger);
    const drawer = await screen.findByRole("dialog", { name: "Maya" });
    expect(trigger).toHaveAttribute("aria-expanded", "true");
    expect(drawer).toHaveTextContent("@maya");
    expect(screen.getByRole("link", { name: "Profile" })).toHaveAttribute("href", "/maya");

    await user.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(trigger).toHaveFocus();
  });
});
