import { beforeEach, describe, expect, it, vi } from "vitest";
import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { HttpResponse, http } from "msw";
import Home from "../../pages/Home";
import PostView from "../../pages/PostView";
import Bookmarks from "../../pages/Bookmarks";
import HashtagFeed from "../../pages/HashtagFeed";
import { server } from "../mocks/server";
import { TOKEN_KEY, apiPath, regularUser } from "../mocks/fixtures";
import { asFeedItem, makePost } from "../mocks/posts";
import { renderPosts } from "./render";

vi.mock("../../features/auth/context/useAuth", () => ({
  default: () => ({ user: regularUser, status: "authenticated" }),
}));
// jsdom has no layout, so Virtuoso would render no rows: render them all.
vi.mock("react-virtuoso", async () => {
  const { forwardRef } = await import("react");
  type Props = {
    data: unknown[];
    itemContent: (index: number, item: unknown) => React.ReactNode;
    computeItemKey: (index: number, item: unknown) => React.Key;
  };
  const Virtuoso = forwardRef<unknown, Props>(({ data, itemContent, computeItemKey }, _ref) => (
    <div>
      {data.map((item, index) => (
        <div key={computeItemKey(index, item)}>{itemContent(index, item)}</div>
      ))}
    </div>
  ));
  return { Virtuoso };
});
vi.mock("sonner", () => ({ toast: Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn() }) }));

describe("post pages", () => {
  beforeEach(() => localStorage.setItem(TOKEN_KEY, "test-token"));

  it("Home: h1, real tabs synced to the URL, empty Following timeline", async () => {
    const user = userEvent.setup();
    server.use(
      http.get(apiPath("/api/post"), ({ request }) => {
        const feedType = new URL(request.url).searchParams.get("feedType");
        const posts = feedType === "following" ? [] : [asFeedItem(makePost({ content: "for you post" }))];
        return HttpResponse.json({ posts, nextCursor: null, feedType });
      }),
    );
    renderPosts(<Home />, { path: "/home" });
    expect(screen.getByRole("heading", { level: 1, name: "Home" })).toBeInTheDocument();
    expect(screen.getByRole("tablist", { name: "Timelines" })).toBeInTheDocument();
    expect(screen.getByRole("tab", { name: "For you" })).toHaveAttribute("aria-selected", "true");
    expect(await screen.findByText("for you post")).toBeInTheDocument();
    await user.click(screen.getByRole("tab", { name: "Following" }));
    expect(await screen.findByText("Welcome to your timeline")).toBeInTheDocument();
    expect(screen.getByTestId("location")).toHaveTextContent("/home?feed=following");
  });

  it("Home: a failed first load shows ErrorState with Retry (no empty state)", async () => {
    const user = userEvent.setup();
    let fail = true;
    server.use(
      http.get(apiPath("/api/post"), () =>
        fail
          ? HttpResponse.json({ code: "internal_error", message: "boom" }, { status: 500 })
          : HttpResponse.json({
              posts: [asFeedItem(makePost({ content: "recovered" }))],
              nextCursor: null,
              feedType: "for-you",
            }),
      ),
    );
    renderPosts(<Home />, { path: "/home" });
    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("Couldn't load your timeline.");
    expect(screen.queryByText("Nothing here yet")).not.toBeInTheDocument();
    fail = false;
    await user.click(screen.getByRole("button", { name: "Retry" }));
    expect(await screen.findByText("recovered")).toBeInTheDocument();
  });

  it("PostView: 404 shows a friendly not-found state instead of a spinner", async () => {
    server.use(
      http.get(apiPath("/api/post/:id"), () =>
        HttpResponse.json({ code: "not_found", message: "Post not found" }, { status: 404 }),
      ),
    );
    renderPosts(<PostView />, { path: "/grace/status/abc", route: "/:handler/status/:postId" });
    expect(await screen.findByText("This post doesn't exist")).toBeInTheDocument();
    expect(screen.getByRole("heading", { level: 1, name: "Post" })).toBeInTheDocument();
  });

  it("PostView: shows the focal post, its replies and no /view call", async () => {
    const post = makePost({ content: "focal content" });
    const reply = makePost({ content: "a reply", parentId: post.id });
    const requests: string[] = [];
    server.events.on("request:start", ({ request }) =>
      requests.push(`${request.method} ${new URL(request.url).pathname}`),
    );
    server.use(
      http.get(apiPath("/api/post/:id"), () => HttpResponse.json(post)),
      http.get(apiPath("/api/post/:id/replies"), () =>
        HttpResponse.json({ parentPost: post, posts: [reply], nextCursor: null }),
      ),
    );
    renderPosts(<PostView />, { path: `/grace/status/${post.id}`, route: "/:handler/status/:postId" });
    expect(await screen.findByText("focal content")).toBeInTheDocument();
    expect(await screen.findByText("a reply")).toBeInTheDocument();
    expect(screen.getByPlaceholderText("Post your reply")).toBeInTheDocument();
    expect(requests.some((r) => r.endsWith("/view"))).toBe(false);
    server.events.removeAllListeners();
  });

  it("Bookmarks: empty state; Hashtag: lowercase canonical URL and error state", async () => {
    server.use(http.get(apiPath("/api/post/bookmarks"), () => HttpResponse.json({ posts: [], nextCursor: null })));
    const { unmount } = renderPosts(<Bookmarks />, { path: "/bookmarks" });
    expect(await screen.findByText("Save posts for later")).toBeInTheDocument();
    unmount();

    server.use(
      http.get(apiPath("/api/post/tag/:tag"), () =>
        HttpResponse.json({ code: "internal_error", message: "x" }, { status: 500 }),
      ),
    );
    renderPosts(<HashtagFeed />, { path: "/tag/%23WebDev", route: "/tag/:tag" });
    await waitFor(() => expect(screen.getByTestId("location")).toHaveTextContent("/tag/webdev"));
    expect(await screen.findByRole("alert")).toHaveTextContent("Couldn't load this hashtag.");
    expect(screen.getByRole("heading", { level: 1, name: "#webdev" })).toBeInTheDocument();
  });
});
