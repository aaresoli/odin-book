import { describe, expect, it } from "vitest";
import userEvent from "@testing-library/user-event";
import { screen, waitFor } from "@testing-library/react";
import { http, HttpResponse } from "msw";
import Login from "../pages/Login";
import SignUp from "../pages/Signup";
import { AuthProvider } from "../features/auth/context/AuthProvider";
import { renderWithProviders } from "./utils";
import { server } from "./mocks/server";
import { apiPath, TOKEN_KEY } from "./mocks/fixtures";

const renderLogin = () =>
  renderWithProviders(
    <AuthProvider>
      <Login />
    </AuthProvider>,
  );

describe("Login page", () => {
  it("renders sign-in form", () => {
    renderLogin();
    expect(screen.getByRole("button", { name: /sign in$/i })).toBeInTheDocument();
    expect(screen.getByLabelText(/email/i)).toBeInTheDocument();
  });

  it("submits credentials and stores the token", async () => {
    const { queryClient } = renderLogin();
    const user = userEvent.setup();
    await user.type(screen.getByLabelText(/email/i), "ada@example.com");
    await user.type(screen.getByLabelText(/password/i), "123456789");
    await user.click(screen.getByRole("button", { name: /sign in$/i }));

    await waitFor(() => expect(localStorage.getItem(TOKEN_KEY)).toBe("test-token"));
    expect(queryClient.getQueryData(["auth", "me"])).toMatchObject({ handler: "ada" });
  });

  it("validates with the shared schema before calling the API", async () => {
    renderLogin();
    const user = userEvent.setup();
    await user.type(screen.getByLabelText(/email/i), "noemail");
    await user.type(screen.getByLabelText(/password/i), "123");
    await user.click(screen.getByRole("button", { name: /sign in$/i }));

    expect(await screen.findByText(/enter a valid email address/i)).toBeInTheDocument();
    expect(screen.getByLabelText(/email/i)).toHaveAttribute("aria-invalid", "true");
    expect(localStorage.getItem(TOKEN_KEY)).toBeNull();
  });

  it("does not apply the sign-up length rule to login (short passwords reach the API)", async () => {
    renderLogin();
    const user = userEvent.setup();
    await user.type(screen.getByLabelText(/email/i), "ada@example.com");
    await user.type(screen.getByLabelText(/password/i), "wrong");
    await user.click(screen.getByRole("button", { name: /sign in$/i }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Invalid email or password");
  });

  it("lets legacy passwords longer than 72 bytes reach the API (the cap applies to new passwords only)", async () => {
    renderLogin();
    const user = userEvent.setup();
    await user.type(screen.getByLabelText(/email/i), "ada@example.com");
    await user.type(screen.getByLabelText(/password/i), "é".repeat(37)); // 74 bytes
    await user.click(screen.getByRole("button", { name: /sign in$/i }));
    await waitFor(() => expect(localStorage.getItem(TOKEN_KEY)).toBe("test-token"));
    expect(screen.queryByText(/at most 72 bytes/i)).not.toBeInTheDocument();
  });
});

const renderSignUp = () =>
  renderWithProviders(
    <AuthProvider>
      <SignUp />
    </AuthProvider>,
  );

const fillSignUp = async (values: { handler: string; username: string; email: string; password: string }) => {
  const user = userEvent.setup();
  await user.type(screen.getByLabelText(/^handle$/i), values.handler);
  await user.type(screen.getByLabelText(/display name/i), values.username);
  await user.type(screen.getByLabelText(/^email$/i), values.email);
  await user.type(screen.getByLabelText(/^password$/i), values.password);
  await user.click(screen.getByRole("button", { name: /create account/i }));
};

describe("Sign-up page", () => {
  it("rejects reserved handles with the shared schema", async () => {
    renderSignUp();
    await fillSignUp({ handler: "explore", username: "Ex", email: "ex@example.com", password: "password123" });
    expect(await screen.findByText(/this handle is reserved/i)).toBeInTheDocument();
    expect(screen.getByLabelText(/^handle$/i)).toHaveFocus();
  });

  it("signs in with the token returned by register (no second login call)", async () => {
    let loginCalls = 0;
    server.use(
      http.post(apiPath("/api/auth/login"), () => {
        loginCalls += 1;
        return HttpResponse.json({}, { status: 500 });
      }),
    );
    const { queryClient } = renderSignUp();
    await fillSignUp({ handler: "newbie", username: "New", email: "new@example.com", password: "password123" });
    await waitFor(() => expect(localStorage.getItem(TOKEN_KEY)).toBe("test-token"));
    expect(queryClient.getQueryData(["auth", "me"])).toMatchObject({ handler: "newbie" });
    expect(loginCalls).toBe(0);
  });

  it("maps a 409 conflict onto the email field", async () => {
    renderSignUp();
    await fillSignUp({ handler: "taken", username: "T", email: "taken@example.com", password: "password123" });
    expect(await screen.findByText("Email already in use")).toHaveAttribute("id", "email-error");
  });

  it("shows server validation errors per field", async () => {
    server.use(
      http.post(apiPath("/api/auth/register"), () =>
        HttpResponse.json(
          {
            code: "validation_error",
            message: "Invalid input",
            details: { formErrors: [], fieldErrors: { username: ["Display name contains invalid characters"] } },
          },
          { status: 400 },
        ),
      ),
    );
    renderSignUp();
    await fillSignUp({ handler: "valid_one", username: "Okay", email: "ok@example.com", password: "password123" });
    expect(await screen.findByText("Display name contains invalid characters")).toBeInTheDocument();
  });
});
