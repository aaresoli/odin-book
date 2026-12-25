import { describe, expect, it, vi } from "vitest";
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import Settings from "../pages/Settings";
import { AuthProvider } from "../features/auth/context/AuthProvider";
import { queryKeys } from "../shared/api/queryKeys";
import { SHORTCUTS_STORAGE_KEY } from "../hooks/useKeyboardShortcuts";
import { renderWithProviders } from "./utils";
import { server } from "./mocks/server";
import { apiPath, demoUser, regularUser, TOKEN_KEY } from "./mocks/fixtures";

vi.mock("@/shared/lib/toast", () => ({
  toast: Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn(), dismiss: vi.fn() }),
}));

const renderSettings = (user = regularUser, token = "test-token") => {
  localStorage.setItem(TOKEN_KEY, token);
  const result = renderWithProviders(
    <AuthProvider>
      <Settings />
    </AuthProvider>,
    {
      initialEntries: ["/settings"],
    },
  );
  result.queryClient.setQueryData(queryKeys.auth.me, user);
  return result;
};

describe("Settings", () => {
  it("changes the password and stores the re-issued token", async () => {
    const { queryClient } = renderSettings();
    const user = userEvent.setup();
    await user.type(await screen.findByLabelText("Current password"), "old-password");
    await user.type(screen.getByLabelText("New password"), "new-password-1");
    await user.type(screen.getByLabelText("Confirm new password"), "new-password-1");
    await user.click(screen.getByRole("button", { name: "Change password" }));

    await waitFor(() => expect(localStorage.getItem(TOKEN_KEY)).toBe("rotated-token"));
    // Same user, same cache: no logout.
    expect(queryClient.getQueryData(queryKeys.auth.me)).toMatchObject({ id: regularUser.id });
    expect(screen.getByLabelText("Current password")).toHaveValue("");
  });

  it("validates confirmation and the shared password rules before calling the API", async () => {
    let called = false;
    server.use(
      http.post(apiPath("/api/auth/password"), () => {
        called = true;
        return HttpResponse.json({ token: "x" });
      }),
    );
    renderSettings();
    const user = userEvent.setup();
    await user.type(await screen.findByLabelText("Current password"), "old-password");
    await user.type(screen.getByLabelText("New password"), "short");
    await user.type(screen.getByLabelText("Confirm new password"), "different");
    await user.click(screen.getByRole("button", { name: "Change password" }));

    expect(await screen.findByText(/at least 8 characters/i, { selector: "#newPassword-error" })).toBeInTheDocument();
    expect(screen.getByText("Passwords don't match.")).toBeInTheDocument();
    expect(screen.getByLabelText("New password")).toHaveFocus();
    expect(called).toBe(false);
  });

  it("shows a wrong current password on its field", async () => {
    renderSettings();
    const user = userEvent.setup();
    await user.type(await screen.findByLabelText("Current password"), "nope-nope");
    await user.type(screen.getByLabelText("New password"), "new-password-1");
    await user.type(screen.getByLabelText("Confirm new password"), "new-password-1");
    await user.click(screen.getByRole("button", { name: "Change password" }));
    expect(await screen.findByText("Current password is incorrect")).toHaveAttribute("id", "currentPassword-error");
    expect(localStorage.getItem(TOKEN_KEY)).toBe("test-token");
  });

  it("logs out everywhere after confirmation and clears the local session", async () => {
    const { queryClient } = renderSettings();
    const user = userEvent.setup();
    await user.click(await screen.findByRole("button", { name: "Log out everywhere" }));
    const dialog = await screen.findByRole("alertdialog");
    await user.click(within(dialog).getByRole("button", { name: "Log out everywhere" }));

    await waitFor(() => expect(localStorage.getItem(TOKEN_KEY)).toBeNull());
    expect(queryClient.getQueryData(queryKeys.auth.me)).toBeUndefined();
  });

  it("disables password and session controls for the demo account", async () => {
    renderSettings(demoUser, "demo-token");
    expect(await screen.findByLabelText("Current password")).toBeDisabled();
    expect(screen.getByRole("button", { name: "Change password" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Log out everywhere" })).toBeDisabled();
    expect(screen.getAllByText(/demo account is shared/i)).toHaveLength(2);
  });

  it("toggles single-key keyboard shortcuts", async () => {
    renderSettings();
    const toggle = await screen.findByRole("switch", { name: "Keyboard shortcuts" });
    expect(toggle).toHaveAttribute("aria-checked", "true");
    await userEvent.click(toggle);
    expect(toggle).toHaveAttribute("aria-checked", "false");
    expect(localStorage.getItem(SHORTCUTS_STORAGE_KEY)).not.toBeNull();
  });
});
