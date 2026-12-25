import { beforeEach, describe, expect, it, vi } from "vitest";
import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import ToggleFollowButton from "../components/ToggleFollowButton";
import { renderWithProviders } from "./utils";
import { server } from "./mocks/server";
import { apiPath, regularUser, TOKEN_KEY } from "./mocks/fixtures";

vi.mock("../features/auth/context/useAuth", () => ({
  default: () => ({ user: regularUser, status: "authenticated" }),
}));

vi.mock("@/shared/lib/toast", () => ({
  toast: Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn() }),
}));

const target = { id: "33333333-3333-4333-8333-333333333333", handler: "target" };

describe("ToggleFollowButton", () => {
  beforeEach(() => localStorage.setItem(TOKEN_KEY, "test-token"));

  it("names the action with the handle and exposes the state", () => {
    renderWithProviders(<ToggleFollowButton following={false} user={target} />);
    const button = screen.getByRole("button", { name: "Follow @target" });
    expect(button).toHaveAttribute("aria-pressed", "false");
  });

  it("sends PUT to follow and DELETE to unfollow", async () => {
    const calls: string[] = [];
    server.use(
      http.put(apiPath("/api/user/:id/follow"), ({ params }) => {
        calls.push(`PUT ${String(params.id)}`);
        return HttpResponse.json({ following: true, followerCount: 1 });
      }),
      http.delete(apiPath("/api/user/:id/follow"), ({ params }) => {
        calls.push(`DELETE ${String(params.id)}`);
        return HttpResponse.json({ following: false, followerCount: 0 });
      }),
    );
    const ue = userEvent.setup();
    const { rerender } = renderWithProviders(<ToggleFollowButton following={false} user={target} />);
    await ue.click(screen.getByRole("button", { name: "Follow @target" }));
    await waitFor(() => expect(calls).toEqual([`PUT ${target.id}`]));

    rerender(<ToggleFollowButton following user={target} />);
    await ue.click(screen.getByRole("button", { name: /@target/ }));
    await waitFor(() => expect(calls).toEqual([`PUT ${target.id}`, `DELETE ${target.id}`]));
  });

  it("is hidden for the signed-in user", () => {
    renderWithProviders(<ToggleFollowButton following={false} user={regularUser} />);
    expect(screen.queryByRole("button")).not.toBeInTheDocument();
  });
});
