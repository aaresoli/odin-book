import { describe, expect, it, vi } from "vitest";
import userEvent from "@testing-library/user-event";
import { screen, waitFor } from "@testing-library/react";
import Login from "../pages/Login";
import { AuthProvider } from "../features/auth/context/AuthProvider";
import { renderWithProviders } from "./utils";

describe("Login page", () => {
  it("renders sign-in form", () => {
    renderWithProviders(
      <AuthProvider>
        <Login />
      </AuthProvider>,
    );
    expect(screen.getByRole("button", { name: /sign in$/i })).toBeInTheDocument();
    expect(screen.getByLabelText(/email/i)).toBeInTheDocument();
  });

  it("submits credentials successfully", async () => {
    const userDto = {
      id: "demo-id",
      email: "demo@example.com",
      username: "Demo",
      handler: "demo",
      avatar: null,
    };
    const fetchMock = vi.spyOn(globalThis, "fetch").mockImplementation(
      async (input: RequestInfo | URL) => {
        const u = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
        if (u.includes("/api/auth/login")) {
          return new Response(
            JSON.stringify({ token: "test-token", user: userDto }),
            { status: 200, headers: { "Content-Type": "application/json" } },
          );
        }
        return new Response("not found", { status: 404 });
      },
    );

    renderWithProviders(
      <AuthProvider>
        <Login />
      </AuthProvider>,
    );
    const user = userEvent.setup();
    await user.type(screen.getByLabelText(/email/i), "demo@example.com");
    await user.type(screen.getByLabelText(/password/i), "123456789");
    await user.click(screen.getByRole("button", { name: /sign in$/i }));

    await waitFor(() => {
      expect(localStorage.getItem("odin_book_token")).toBe("test-token");
    });
    fetchMock.mockRestore();
  });

  it("shows validation errors for invalid input", async () => {
    renderWithProviders(
      <AuthProvider>
        <Login />
      </AuthProvider>,
    );
    const user = userEvent.setup();
    await user.type(screen.getByLabelText(/email/i), "noemail");
    await user.type(screen.getByLabelText(/password/i), "123");
    await user.click(screen.getByRole("button", { name: /sign in$/i }));

    expect(
      await screen.findByText(/valid email address/i),
    ).toBeInTheDocument();
  });

  it("uses the shared eight-character password rule", async () => {
    renderWithProviders(
      <AuthProvider>
        <Login />
      </AuthProvider>,
    );
    const user = userEvent.setup();
    await user.type(screen.getByLabelText(/email/i), "demo@example.com");
    await user.type(screen.getByLabelText(/password/i), "1234567");
    await user.click(screen.getByRole("button", { name: /sign in$/i }));

    expect(
      await screen.findByText(/at least 8 characters/i),
    ).toBeInTheDocument();
  });
});
