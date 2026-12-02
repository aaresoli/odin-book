import { describe, expect, it } from "vitest";
import { act, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { QueryClientProvider, useQuery, type QueryClient } from "@tanstack/react-query";
import { createMemoryRouter, RouterProvider, useLocation } from "react-router-dom";
import { DATA_ROUTER_FUTURE, ROUTER_PROVIDER_FUTURE } from "../app/routerFuture";
import { AuthProvider } from "../features/auth/context/AuthProvider";
import useAuth from "../features/auth/context/useAuth";
import RequireAuth from "../features/auth/components/RequireAuth";
import RedirectIfAuthenticated from "../features/auth/components/RedirectIfAuthenticated";
import { getReturnPath } from "../features/auth/returnPath";
import { apiFetch } from "../shared/api/authenticatedFetch";
import { emitUnauthorized } from "../shared/api/authEvents";
import { createQueryClient } from "../shared/api/queryClient";
import { queryKeys } from "../shared/api/queryKeys";
import { server } from "./mocks/server";
import { apiPath, TOKEN_KEY } from "./mocks/fixtures";

const LoginProbe = () => {
  const location = useLocation();
  const { login } = useAuth();
  return (
    <div>
      <h1>Login page</h1>
      <p data-testid="return-path">{getReturnPath(location.state)}</p>
      <button type="button" onClick={() => void login({ email: "ada@example.com", password: "x" })}>
        log in as ada
      </button>
      <button type="button" onClick={() => void login({ email: "demo@example.com", password: "x" })}>
        log in as demo
      </button>
    </div>
  );
};

const ProtectedProbe = () => {
  const { user, logout, updateUser } = useAuth();
  const location = useLocation();
  const bookmarks = useQuery({
    queryKey: queryKeys.posts.bookmarks(""),
    queryFn: () => apiFetch<{ owner: string }>("/api/post/bookmarks"),
  });
  return (
    <div>
      <h1>Protected page</h1>
      <p data-testid="where">{`${location.pathname}${location.search}${location.hash}`}</p>
      <p data-testid="handle">{user?.handler}</p>
      <p data-testid="bookmarks-owner">{bookmarks.data?.owner ?? "loading"}</p>
      <button type="button" onClick={logout}>
        log out
      </button>
      <button type="button" onClick={() => void updateUser()}>
        refresh profile
      </button>
    </div>
  );
};

const bookmarksHandler = http.get(apiPath("/api/post/bookmarks"), ({ request }) => {
  const token = request.headers.get("Authorization");
  return HttpResponse.json({ owner: token === "Bearer demo-token" ? "demo" : "ada" });
});

const renderApp = (initialEntry: string, queryClient: QueryClient = createQueryClient()) => {
  const router = createMemoryRouter(
    [
      { element: <RedirectIfAuthenticated />, children: [{ path: "/login", element: <LoginProbe /> }] },
      {
        element: <RequireAuth />,
        children: [
          { path: "/messages", element: <ProtectedProbe /> },
          { path: "/home", element: <ProtectedProbe /> },
        ],
      },
    ],
    { initialEntries: [initialEntry], future: DATA_ROUTER_FUTURE },
  );
  render(
    <QueryClientProvider client={queryClient}>
      <AuthProvider sessionRetryDelayMs={1}>
        <RouterProvider router={router} future={ROUTER_PROVIDER_FUTURE} />
      </AuthProvider>
    </QueryClientProvider>,
  );
  return { router, queryClient };
};

describe("session", () => {
  it("sends anonymous visitors to /login and returns them to path + search + hash after login", async () => {
    server.use(bookmarksHandler);
    renderApp("/messages?with=ada#latest");
    expect(await screen.findByRole("heading", { name: "Login page" })).toBeInTheDocument();
    expect(screen.getByTestId("return-path")).toHaveTextContent("/messages?with=ada#latest");

    await userEvent.click(screen.getByRole("button", { name: "log in as ada" }));
    expect(await screen.findByRole("heading", { name: "Protected page" })).toBeInTheDocument();
    expect(screen.getByTestId("where")).toHaveTextContent("/messages?with=ada#latest");
  });

  it("keeps the token on a network failure during boot and recovers on retry (FE-05)", async () => {
    localStorage.setItem(TOKEN_KEY, "test-token");
    server.use(bookmarksHandler, http.get(apiPath("/api/auth/me"), () => HttpResponse.error()));
    renderApp("/home");

    expect(await screen.findByText("Can't reach Odin Book")).toBeInTheDocument();
    expect(localStorage.getItem(TOKEN_KEY)).toBe("test-token");

    server.resetHandlers();
    server.use(bookmarksHandler);
    await userEvent.click(screen.getByRole("button", { name: /retry/i }));
    expect(await screen.findByRole("heading", { name: "Protected page" })).toBeInTheDocument();
    expect(screen.getByTestId("handle")).toHaveTextContent("ada");
  });

  it("keeps the session on 5xx during boot", async () => {
    localStorage.setItem(TOKEN_KEY, "test-token");
    server.use(
      http.get(apiPath("/api/auth/me"), () =>
        HttpResponse.json({ code: "internal_error", message: "Boom" }, { status: 500 }),
      ),
    );
    renderApp("/home");
    expect(await screen.findByText("Can't reach Odin Book")).toBeInTheDocument();
    expect(localStorage.getItem(TOKEN_KEY)).toBe("test-token");
  });

  it("clears a rejected token at boot and redirects to /login with the return path", async () => {
    localStorage.setItem(TOKEN_KEY, "revoked-token");
    renderApp("/messages?with=ada");
    expect(await screen.findByRole("heading", { name: "Login page" })).toBeInTheDocument();
    expect(localStorage.getItem(TOKEN_KEY)).toBeNull();
    expect(screen.getByTestId("return-path")).toHaveTextContent("/messages?with=ada");
  });

  it("ends the session on any 401 and clears cached data (SEC-30, FE-13)", async () => {
    localStorage.setItem(TOKEN_KEY, "test-token");
    server.use(bookmarksHandler);
    const { queryClient } = renderApp("/messages");
    await waitFor(() => expect(screen.getByTestId("bookmarks-owner")).toHaveTextContent("ada"));

    server.use(
      http.get(apiPath("/api/post/bookmarks"), () =>
        HttpResponse.json({ code: "unauthorized", message: "Token revoked" }, { status: 401 }),
      ),
    );
    await act(async () => {
      await queryClient.refetchQueries({ queryKey: queryKeys.posts.all }).catch(() => undefined);
    });

    expect(await screen.findByRole("heading", { name: "Login page" })).toBeInTheDocument();
    expect(localStorage.getItem(TOKEN_KEY)).toBeNull();
    expect(screen.getByTestId("return-path")).toHaveTextContent("/messages");
    expect(queryClient.getQueryData(queryKeys.posts.bookmarks(""))).toBeUndefined();
  });

  it("ignores a 401 from a request sent with an older token", async () => {
    localStorage.setItem(TOKEN_KEY, "test-token");
    server.use(bookmarksHandler);
    renderApp("/home");
    expect(await screen.findByRole("heading", { name: "Protected page" })).toBeInTheDocument();
    act(() => emitUnauthorized({ token: "some-older-token" }));
    expect(screen.getByRole("heading", { name: "Protected page" })).toBeInTheDocument();
    expect(localStorage.getItem(TOKEN_KEY)).toBe("test-token");
  });

  it("logout clears every cached query and does not keep a return path (FE-01)", async () => {
    localStorage.setItem(TOKEN_KEY, "test-token");
    server.use(bookmarksHandler);
    const { queryClient } = renderApp("/messages");
    await waitFor(() => expect(screen.getByTestId("bookmarks-owner")).toHaveTextContent("ada"));

    await userEvent.click(screen.getByRole("button", { name: "log out" }));
    expect(await screen.findByRole("heading", { name: "Login page" })).toBeInTheDocument();
    expect(screen.getByTestId("return-path")).toHaveTextContent("/home");
    expect(localStorage.getItem(TOKEN_KEY)).toBeNull();
    // Only the (disabled, empty) session query may be re-created by its observer.
    expect(queryClient.getQueryCache().getAll().filter((query) => query.state.data !== undefined)).toHaveLength(0);
  });

  it("the next account never sees the previous account's cached data", async () => {
    localStorage.setItem(TOKEN_KEY, "test-token");
    server.use(bookmarksHandler);
    renderApp("/home");
    await waitFor(() => expect(screen.getByTestId("bookmarks-owner")).toHaveTextContent("ada"));

    await userEvent.click(screen.getByRole("button", { name: "log out" }));
    await userEvent.click(await screen.findByRole("button", { name: "log in as demo" }));
    expect(await screen.findByTestId("handle")).toHaveTextContent("demo");
    // Never renders ada's cached bookmarks: loading first, then demo's.
    expect(screen.getByTestId("bookmarks-owner")).not.toHaveTextContent("ada");
    await waitFor(() => expect(screen.getByTestId("bookmarks-owner")).toHaveTextContent("demo"));
  });

  it("refreshing the profile never shows the boot screen (FE-09)", async () => {
    localStorage.setItem(TOKEN_KEY, "test-token");
    server.use(bookmarksHandler);
    renderApp("/home");
    expect(await screen.findByRole("heading", { name: "Protected page" })).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "refresh profile" }));
    expect(screen.queryByText("Loading Odin Book…")).not.toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Protected page" })).toBeInTheDocument();
  });

  it("follows a logout in another tab", async () => {
    localStorage.setItem(TOKEN_KEY, "test-token");
    server.use(bookmarksHandler);
    renderApp("/home");
    expect(await screen.findByRole("heading", { name: "Protected page" })).toBeInTheDocument();
    act(() => {
      localStorage.removeItem(TOKEN_KEY);
      window.dispatchEvent(new StorageEvent("storage", { key: TOKEN_KEY, newValue: null }));
    });
    expect(await screen.findByRole("heading", { name: "Login page" })).toBeInTheDocument();
  });
});
