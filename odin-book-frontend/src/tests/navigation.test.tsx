import type { ReactElement } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClientProvider } from "@tanstack/react-query";
import { HttpResponse, delay, http } from "msw";
import { BrowserRouter, Link, Route, Routes, useLocation } from "react-router-dom";
import { ScrollRestoration } from "../app/routes/ScrollRestoration";
import { BlockDialogProvider } from "../features/social/context/BlockDialogContext";
import FollowList from "../pages/FollowList";
import HashtagFeed from "../pages/HashtagFeed";
import Messages from "../pages/Messages";
import Profile from "../pages/Profile";
import { server } from "./mocks/server";
import { TOKEN_KEY, apiPath, regularUser } from "./mocks/fixtures";
import { makeMessage, otherUser } from "./mocks/socialHandlers";
import { createTestQueryClient } from "./utils";

vi.mock("../features/auth/context/useAuth", () => ({
  default: () => ({ user: regularUser, status: "authenticated" }),
}));

const Where = () => <output data-testid="where">{useLocation().pathname}</output>;

const renderAt = (path: string, routes: ReactElement) => {
  window.history.replaceState(null, "", path);
  return render(
    <QueryClientProvider client={createTestQueryClient()}>
      <BrowserRouter>
        <BlockDialogProvider>
          <Where />
          <Routes>
            <Route path="/start" element={<Link to="/tag/webdev">go</Link>} />
            {routes}
            <Route path="*" element={null} />
          </Routes>
        </BlockDialogProvider>
      </BrowserRouter>
    </QueryClientProvider>,
  );
};

describe("Back buttons", () => {
  beforeEach(() => {
    localStorage.setItem(TOKEN_KEY, "test-token");
    server.use(
      http.get(apiPath("/api/post/tag/:tag"), () => HttpResponse.json({ posts: [], nextCursor: null })),
      http.get(apiPath("/api/user/slow"), async () => {
        await delay("infinite");
      }),
    );
    // The browser tab has earlier entries, but the app was entered on this page.
    window.history.pushState(null, "", "/elsewhere");
  });
  afterEach(() => window.history.replaceState(null, "", "/"));

  it.each([
    ["HashtagFeed", "/tag/webdev", "/tag/:tag", HashtagFeed, "/explore"],
    ["Profile", "/grace", "/:handler", Profile, "/home"],
    ["a loading profile", "/slow", "/:handler", Profile, "/home"],
    ["FollowList", "/grace/followers", "/:handler/followers", FollowList, "/grace"],
  ])("%s stays in the app when it was the first page", async (name, path, route, Page, fallback) => {
    renderAt(path, <Route path={route} element={<Page />} />);
    if (name === "Profile") await screen.findByRole("heading", { level: 1, name: "Grace Hopper" });
    await userEvent.click(await screen.findByRole("button", { name: "Back" }));
    expect(screen.getByTestId("where").textContent).toBe(fallback);
  });

  it("returns to the previous page of the app", async () => {
    renderAt("/start", <Route path="/tag/:tag" element={<HashtagFeed />} />);
    await userEvent.click(screen.getByRole("link", { name: "go" }));
    await userEvent.click(await screen.findByRole("button", { name: "Back" }));
    await waitFor(() => expect(screen.getByTestId("where").textContent).toBe("/start"));
  });
});

describe("Messages titles", () => {
  it("names the partner in a thread, also from the cache, and the inbox after returning", async () => {
    // A phone: the thread replaces the list and has a Back button.
    vi.spyOn(window, "matchMedia").mockReturnValue({ matches: false } as MediaQueryList);
    localStorage.setItem(TOKEN_KEY, "test-token");
    server.use(
      http.get(apiPath("/api/messages/conversations"), () =>
        HttpResponse.json({
          conversations: [{ user: otherUser, lastMessage: makeMessage({ id: "m1" }), unreadCount: 0 }],
          nextCursor: null,
        }),
      ),
      http.get(apiPath(`/api/messages/${otherUser.id}`), () => HttpResponse.json({ messages: [], nextCursor: null })),
    );
    renderAt(
      "/messages",
      <>
        <Route path="/messages" element={<Messages />} />
        <Route path="/messages/:handle" element={<Messages />} />
      </>,
    );
    expect(document.title).toBe("Messages / Odin Book");
    await userEvent.click(await screen.findByRole("link", { name: /Grace Hopper/ }));
    expect(document.title).toBe("Messages with Grace Hopper / Odin Book");
    await userEvent.click(screen.getByRole("button", { name: "Back to messages" }));
    expect(document.title).toBe("Messages / Odin Book");
  });
});

describe("ScrollRestoration", () => {
  it("survives a malformed hash and still finds an encoded one", async () => {
    vi.spyOn(window, "scrollTo").mockImplementation(() => undefined);
    const scrolled = vi.fn();
    Element.prototype.scrollIntoView = scrolled;
    renderAt(
      "/hash",
      <Route
        path="/hash"
        element={
          <>
            <ScrollRestoration />
            <Link to="#%">broken</Link>
            <Link to="#a%20b">encoded</Link>
            <p id="a b">target</p>
          </>
        }
      />,
    );
    await userEvent.click(screen.getByRole("link", { name: "broken" }));
    expect(screen.getByText("target")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("link", { name: "encoded" }));
    expect(scrolled).toHaveBeenCalledTimes(1);
  });
});
