import { beforeEach, describe, expect, it, vi } from "vitest";
import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { toast } from "sonner";
import ToggleFollowButton from "../components/ToggleFollowButton";
import { renderWithProviders } from "./utils";
import type { AuthUser } from "../shared/types";
import type { PublicUser } from "../shared/types";

vi.mock("../features/auth/context/useAuth", () => ({
  default: () => ({
    user: {
      id: "viewer-id",
      email: "viewer@example.com",
      username: "Viewer",
      handler: "viewer",
      avatar: null,
    } satisfies AuthUser,
    loading: false,
    error: null,
    login: vi.fn(),
    register: vi.fn(),
    logout: vi.fn(),
    clearError: vi.fn(),
    updateUser: vi.fn(),
  }),
}));

vi.mock("sonner", () => ({
  toast: Object.assign(vi.fn(), {
    success: vi.fn(),
    error: vi.fn(),
  }),
}));

const user: PublicUser = {
  id: "target-id",
  username: "Target",
  handler: "target",
  avatar: null,
  followers: [],
};

describe("ToggleFollowButton", () => {
  beforeEach(() => {
    localStorage.setItem("odin_book_token", "test-token");
  });

  it("renders 'Follow' when not following", () => {
    renderWithProviders(<ToggleFollowButton isFollowing={false} user={user} />);
    expect(screen.getByRole("button", { name: /follow/i })).toBeInTheDocument();
  });

  it("calls the follow API on click", async () => {
    const fetchMock = vi.spyOn(globalThis, "fetch").mockImplementation(
      async (input: RequestInfo | URL, init?: RequestInit) => {
        const u = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
        if (u.includes("/api/user/") && u.includes("/follow") && init?.method === "POST") {
          return new Response(JSON.stringify({ following: true }), {
            status: 200,
            headers: { "Content-Type": "application/json" },
          });
        }
        return new Response("not found", { status: 404 });
      },
    );

    renderWithProviders(<ToggleFollowButton isFollowing={false} user={user} />);
    const ue = userEvent.setup();
    await ue.click(screen.getByRole("button", { name: /follow/i }));

    await waitFor(() => {
      expect(toast.success).toHaveBeenCalled();
    });
    fetchMock.mockRestore();
  });
});
