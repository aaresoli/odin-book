/**
 * Content that is already on screen survives a failed refresh or next page: the full error state
 * is for pages with nothing to show, and a failed next page is an inline Retry.
 */
import type { ReactElement } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { HttpResponse, http } from "msw";
import Explore from "../pages/Explore";
import FollowList from "../pages/FollowList";
import HashtagFeed from "../pages/HashtagFeed";
import Notifications from "../pages/Notifications";
import PostView from "../pages/PostView";
import Profile from "../pages/Profile";
import Settings from "../pages/Settings";
import ConversationList from "../features/messages/components/ConversationList";
import MessageThread from "../features/messages/components/MessageThread";
import PostInteractorsSheet from "../components/PostInteractorsSheet";
import RightSidebar from "../components/RightSidebar";
import { server } from "./mocks/server";
import { TOKEN_KEY, apiPath, regularUser } from "./mocks/fixtures";
import { VisibleIntersectionObserver } from "./mocks/intersectionObserver";
import { asFeedItem, makePost } from "./mocks/posts";
import { makeListUser, makeMessage, makeNotification, makeProfile, otherUser } from "./mocks/socialHandlers";
import { renderPosts } from "./posts/render";

vi.mock("../features/auth/context/useAuth", () => ({
  default: () => ({ user: regularUser, status: "authenticated", setUser: vi.fn() }),
}));
vi.mock("@/shared/lib/toast", () => ({
  toast: Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn(), dismiss: vi.fn() }),
}));

const post = makePost({ content: "a post on screen" });
const failure = () => HttpResponse.json({ code: "internal_error", message: "boom" }, { status: 500 });
const listed = { users: [makeListUser()], nextCursor: null };

interface Case {
  name: string;
  ui: ReactElement;
  path?: string;
  route?: string;
  /** API path → answer of the first page. */
  api: Record<string, object>;
  /** Text that must stay. */
  shows: string | RegExp;
}

const profileApi = {
  "/api/user/grace": makeProfile(),
  "/api/post/user/grace": { user: makeProfile(), posts: [asFeedItem(post)], nextCursor: null, tab: "posts" },
};

const thread: Case = {
  name: "MessageThread",
  ui: <MessageThread partner={otherUser} />,
  api: {
    [`/api/messages/${otherUser.id}`]: { messages: [makeMessage({ id: "m1", content: "hey" })], nextCursor: null },
  },
  shows: "hey",
};
const replies: Case = {
  name: "PostView",
  ui: <PostView />,
  path: `/grace/status/${post.id}`,
  route: "/:handler/status/:postId",
  api: {
    [`/api/post/${post.id}`]: post,
    [`/api/post/${post.id}/replies`]: { posts: [makePost({ content: "a reply" })], nextCursor: null },
  },
  shows: "a reply",
};
const paged: Case[] = [
  {
    name: "Notifications",
    ui: <Notifications />,
    path: "/notifications",
    api: {
      "/api/user/notifications": {
        notifications: [makeNotification({ id: "n1", type: "LIKE", isRead: true })],
        nextCursor: null,
        unreadCount: 0,
        allRead: true,
      },
    },
    shows: /liked your post/,
  },
  {
    name: "ConversationList",
    ui: <ConversationList />,
    api: {
      "/api/messages/conversations": {
        conversations: [{ user: otherUser, lastMessage: makeMessage({ id: "m1" }), unreadCount: 0 }],
        nextCursor: null,
      },
    },
    shows: "Grace Hopper",
  },
  { name: "Profile posts", ui: <Profile />, path: "/grace", route: "/:handler", api: profileApi, shows: post.content! },
  {
    name: "FollowList",
    ui: <FollowList />,
    path: "/ada/followers",
    route: "/:handler/followers",
    api: { "/api/user/ada": makeProfile({ handler: "ada" }), "/api/user/ada/followers": listed },
    shows: "Grace Hopper",
  },
  {
    name: "Explore search",
    ui: <Explore />,
    path: "/explore?q=hopper",
    api: { "/api/user/search": listed, "/api/post/search": { posts: [post], nextCursor: null } },
    shows: post.content!,
  },
  {
    name: "Hashtag feed",
    ui: <HashtagFeed />,
    path: "/tag/webdev",
    route: "/tag/:tag",
    api: { "/api/post/tag/webdev": { posts: [post], nextCursor: null } },
    shows: post.content!,
  },
  replies,
];
/** Lists with a "Show more" button. */
const buttonPaged: Case[] = [
  {
    name: "Settings → muted accounts",
    ui: <Settings />,
    api: { "/api/user/me/muted": listed },
    shows: "Grace Hopper",
  },
  {
    name: "PostInteractorsSheet",
    ui: <PostInteractorsSheet open onOpenChange={() => undefined} postId={post.id} type="likes" />,
    api: { [`/api/post/${post.id}/likes/users`]: listed },
    shows: "Grace Hopper",
  },
];
const unpaged: Case[] = [
  {
    name: "Explore trends and suggestions",
    ui: <Explore />,
    path: "/explore",
    api: { "/api/user/suggested": listed, "/api/post/trends": { topics: [{ tag: "webdev", count: 3 }] } },
    shows: "#webdev",
  },
  {
    name: "RightSidebar",
    ui: <RightSidebar />,
    api: { "/api/user/suggested": listed, "/api/post/trends": { topics: [{ tag: "webdev", count: 3 }] } },
    shows: "#webdev",
  },
];

const serve = (api: Case["api"]) =>
  server.use(...Object.entries(api).map(([path, body]) => http.get(apiPath(path), () => HttpResponse.json(body))));

/** Time for the answers and the re-render that follows them (or for a request loop to show). */
const settle = () => act(() => new Promise((resolve) => setTimeout(resolve, 80)));

describe("load errors", () => {
  beforeEach(() => localStorage.setItem(TOKEN_KEY, "test-token"));
  afterEach(() => vi.unstubAllGlobals());

  it.each([thread, ...paged, ...buttonPaged, ...unpaged])(
    "$name keeps its content when a refresh fails",
    async ({ ui, path, route, api, shows }) => {
      serve(api);
      const { queryClient } = renderPosts(ui, { path, route });
      await screen.findAllByText(shows);
      await waitFor(() => expect(queryClient.isFetching()).toBe(0));

      let failed = 0;
      server.use(
        http.get("*", () => {
          failed += 1;
          return failure();
        }),
      );
      await act(async () => {
        await queryClient.refetchQueries({ type: "active" });
      });
      await settle();
      expect(failed).toBeGreaterThan(0);
      expect(screen.getAllByText(shows).length).toBeGreaterThan(0);
      expect(screen.queryByText(/^Couldn't/)).not.toBeInTheDocument();
    },
  );

  it("keeps the suggestions of Explore and the sidebar when a refresh fails", async () => {
    serve(unpaged[0].api);
    const { queryClient } = renderPosts(
      <>
        <Explore />
        <RightSidebar />
      </>,
      { path: "/explore" },
    );
    await waitFor(() => expect(screen.getAllByText("Grace Hopper")).toHaveLength(2));
    server.use(http.get("*", failure));
    await act(async () => {
      await queryClient.refetchQueries({ type: "active" });
    });
    await settle();
    expect(screen.getAllByText("Grace Hopper")).toHaveLength(2);
  });

  it("still replaces a post that turns out to be deleted", async () => {
    serve(replies.api);
    const { queryClient } = renderPosts(replies.ui, replies);
    await screen.findByText("a reply");
    server.use(http.get("*", () => HttpResponse.json({ code: "not_found", message: "Gone" }, { status: 404 })));
    await act(async () => {
      await queryClient.refetchQueries({ type: "active" });
    });
    await settle();
    expect(screen.getByText("This post doesn't exist")).toBeInTheDocument();
    expect(screen.queryByText("a reply")).not.toBeInTheDocument();
  });

  /** Serves a first page with a cursor, and fails every later page. */
  const failNextPages = (api: Case["api"]) => {
    const later: string[] = [];
    server.use(
      ...Object.entries(api).map(([path, body]) =>
        http.get(apiPath(path), ({ request }) => {
          if (new URL(request.url).searchParams.get("cursor")) {
            later.push(path);
            return failure();
          }
          return HttpResponse.json("nextCursor" in body ? { ...body, nextCursor: "c2" } : body);
        }),
      ),
    );
    return later;
  };
  it.each(paged)(
    "$name asks for a failing next page once, then offers Retry",
    async ({ ui, path, route, api, shows }) => {
      vi.stubGlobal("IntersectionObserver", VisibleIntersectionObserver);
      const later = failNextPages(api);
      renderPosts(ui, { path, route });
      await screen.findAllByText(shows);
      await waitFor(() => expect(later.length).toBeGreaterThan(0));
      await settle();
      expect(later).toHaveLength(1);
      expect(screen.getAllByText(shows).length).toBeGreaterThan(0);
      expect(screen.getByRole("alert")).toHaveTextContent("Couldn't load more.");

      await userEvent.click(screen.getByRole("button", { name: "Retry" }));
      await settle();
      expect(later).toHaveLength(2);
    },
  );

  it.each(buttonPaged)("$name shows a failing next page inline", async ({ ui, path, route, api, shows }) => {
    const later = failNextPages(api);
    renderPosts(ui, { path, route });
    await screen.findAllByText(shows);
    await userEvent.click(await screen.findByRole("button", { name: "Show more" }));
    expect(await screen.findByText("Couldn't load more.")).toBeInTheDocument();
    expect(screen.getAllByText(shows).length).toBeGreaterThan(0);
    await userEvent.click(screen.getByRole("button", { name: "Retry" }));
    await waitFor(() => expect(later).toHaveLength(2));
  });

  it("MessageThread asks for failing older messages once, then offers Retry", async () => {
    vi.stubGlobal("IntersectionObserver", VisibleIntersectionObserver);
    const later = failNextPages(thread.api);
    renderPosts(thread.ui);
    await screen.findByText("hey");
    await waitFor(() => expect(later.length).toBeGreaterThan(0));
    await settle();
    expect(later).toHaveLength(1);
    expect(screen.getByText("hey")).toBeInTheDocument();
    expect(screen.getByRole("alert")).toHaveTextContent("Couldn't load older messages.");
    await userEvent.click(screen.getByRole("button", { name: "Retry" }));
    await settle();
    expect(later).toHaveLength(2);
  });
});
