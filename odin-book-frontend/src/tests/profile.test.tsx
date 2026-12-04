import { beforeEach, describe, expect, it, vi } from "vitest";
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { Route, Routes } from "react-router-dom";
import { delay, http, HttpResponse } from "msw";
import { toast } from "@/shared/lib/toast";
import type { ProfileUser } from "@shared/types";
import Profile from "../pages/Profile";
import { queryKeys } from "../shared/api/queryKeys";
import { createTestQueryClient, renderWithProviders } from "./utils";
import { renderPosts } from "./posts/render";
import { server } from "./mocks/server";
import { apiPath, regularUser, TOKEN_KEY } from "./mocks/fixtures";
import { makeProfile, otherUser } from "./mocks/socialHandlers";
import { makePost } from "./mocks/posts";
import { userPostsQuery } from "../features/posts/api/postQueries";

vi.mock("../features/auth/context/useAuth", () => ({
  default: () => ({ user: regularUser, status: "authenticated", setUser: vi.fn() }),
}));

vi.mock("@/shared/lib/toast", () => ({
  toast: Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn(), dismiss: vi.fn() }),
}));

const routes = (
  <Routes>
    <Route path="/:handler" element={<Profile />} />
    <Route path="/:handler/replies" element={<Profile />} />
    <Route path="/:handler/media" element={<Profile />} />
    <Route path="/:handler/likes" element={<Profile />} />
  </Routes>
);

const serveProfile = (profile: ProfileUser) =>
  server.use(http.get(apiPath(`/api/user/${profile.handler}`), () => HttpResponse.json(profile)));

const renderProfile = (path = `/${otherUser.handler}`) => renderWithProviders(routes, { initialEntries: [path] });

describe("Profile", () => {
  beforeEach(() => {
    localStorage.setItem(TOKEN_KEY, "test-token");
    vi.mocked(toast).mockClear();
  });

  it("renders the header from GET /api/user/:handle with relationship badges and no Likes tab for others", async () => {
    serveProfile(makeProfile({ relationship: { followedBy: true } }));
    renderProfile();
    expect(await screen.findByRole("heading", { level: 2, name: "Grace Hopper" })).toBeInTheDocument();
    expect(screen.getByText("Follows you")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Follow @grace" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Message @grace" })).toHaveAttribute("href", "/messages/grace");
    const tabs = screen.getByRole("tablist");
    expect(
      within(tabs)
        .getAllByRole("tab")
        .map((t) => t.textContent),
    ).toEqual(["Posts", "Replies", "Media"]);
    expect(within(tabs).getByRole("tab", { name: "Posts" })).toHaveAttribute("aria-selected", "true");
    expect(await screen.findByText("@grace hasn't posted yet")).toBeInTheDocument();
  });

  it("shows the Likes tab on your own profile and selects it from the URL", async () => {
    const own = makeProfile({ ...regularUser, about: null, relationship: { isSelf: true } });
    serveProfile(own);
    renderProfile(`/${regularUser.handler}/likes`);
    const likes = await screen.findByRole("tab", { name: "Likes" });
    expect(likes).toHaveAttribute("aria-selected", "true");
    expect(screen.getByRole("button", { name: "Edit profile" })).toBeInTheDocument();
    expect(await screen.findByText("You don't have any likes yet")).toBeInTheDocument();
  });

  it("explains an unknown handle instead of spinning (FE-08/UX-15)", async () => {
    renderProfile("/nosuchuser");
    expect(await screen.findByRole("heading", { name: "This account doesn't exist" })).toBeInTheDocument();
  });

  it("shows the blocked-by view without posts or actions", async () => {
    serveProfile(makeProfile({ relationship: { blockedBy: true } }));
    renderProfile();
    expect(await screen.findByText("@grace blocked you")).toBeInTheDocument();
    expect(screen.queryByRole("tablist")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Follow/ })).not.toBeInTheDocument();
    expect(screen.queryByText("Compilers and COBOL.")).not.toBeInTheDocument();
  });

  it("follows optimistically, updating the count, and rolls back on failure", async () => {
    serveProfile(makeProfile());
    let fail = false;
    server.use(
      http.put(apiPath("/api/user/:id/follow"), () =>
        fail
          ? HttpResponse.json({ code: "internal_error", message: "boom" }, { status: 500 })
          : HttpResponse.json({ following: true, followerCount: 11 }),
      ),
    );
    const user = userEvent.setup();
    const { queryClient } = renderProfile();
    await user.click(await screen.findByRole("button", { name: "Follow @grace" }));
    await waitFor(() =>
      expect(queryClient.getQueryData<ProfileUser>(queryKeys.users.profile("grace"))?.relationship.following).toBe(
        true,
      ),
    );
    expect(screen.getByRole("link", { name: /11 Followers/ })).toBeInTheDocument();

    // Server rejects the unfollow → state and count come back.
    server.use(
      http.delete(apiPath("/api/user/:id/follow"), () =>
        HttpResponse.json({ code: "internal_error", message: "boom" }, { status: 500 }),
      ),
    );
    fail = true;
    await user.click(screen.getByRole("button", { name: /@grace/, pressed: true }));
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith("Couldn't unfollow @grace", expect.anything()));
    expect(queryClient.getQueryData<ProfileUser>(queryKeys.users.profile("grace"))?.relationship.following).toBe(true);
    expect(screen.getByRole("link", { name: /11 Followers/ })).toBeInTheDocument();
  });

  it("asks before blocking, then shows the blocked view with Unblock", async () => {
    // Stateful server: the refetch after blocking reflects the block.
    let blocking = false;
    const calls: string[] = [];
    server.use(
      http.get(apiPath("/api/user/grace"), () =>
        HttpResponse.json(
          makeProfile({ relationship: blocking ? { blocking } : { following: true, followedBy: true } }),
        ),
      ),
      http.put(apiPath("/api/user/:id/block"), () => {
        calls.push("PUT block");
        blocking = true;
        return HttpResponse.json({ blocking: true });
      }),
      http.delete(apiPath("/api/user/:id/block"), () => {
        calls.push("DELETE block");
        blocking = false;
        return HttpResponse.json({ blocking: false });
      }),
    );
    const user = userEvent.setup();
    renderProfile();
    await user.click(await screen.findByRole("button", { name: "More actions for @grace" }));
    await user.click(await screen.findByRole("menuitem", { name: "Block @grace" }));
    const dialog = await screen.findByRole("alertdialog", { name: "Block @grace?" });
    expect(calls).toEqual([]);
    await user.click(within(dialog).getByRole("button", { name: "Block" }));
    expect(await screen.findByText("You blocked @grace")).toBeInTheDocument();
    expect(calls).toEqual(["PUT block"]);
    expect(screen.queryByText("Follows you")).not.toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Unblock @grace" }));
    await waitFor(() => expect(calls).toEqual(["PUT block", "DELETE block"]));
  });

  it("mutes without a dialog and offers Undo in the toast (UX-16)", async () => {
    serveProfile(makeProfile());
    const calls: string[] = [];
    server.use(
      http.put(apiPath("/api/user/:id/mute"), () => {
        calls.push("PUT");
        return HttpResponse.json({ muting: true });
      }),
      http.delete(apiPath("/api/user/:id/mute"), () => {
        calls.push("DELETE");
        return HttpResponse.json({ muting: false });
      }),
    );
    const user = userEvent.setup();
    renderProfile();
    await user.click(await screen.findByRole("button", { name: "More actions for @grace" }));
    await user.click(await screen.findByRole("menuitem", { name: "Mute @grace" }));
    expect(await screen.findByText("You muted @grace")).toBeInTheDocument();
    await waitFor(() =>
      expect(toast).toHaveBeenCalledWith("Muted @grace", expect.objectContaining({ action: expect.anything() })),
    );
    const options = vi.mocked(toast).mock.calls.find(([title]) => title === "Muted @grace")?.[1];
    const action = options?.action as { onClick: () => void } | undefined;
    action?.onClick();
    await waitFor(() => expect(calls).toEqual(["PUT", "DELETE"]));
    await waitFor(() => expect(screen.queryByText("You muted @grace")).not.toBeInTheDocument());
  });

  it("reports with a chosen reason", async () => {
    serveProfile(makeProfile());
    let body: unknown;
    server.use(
      http.post(apiPath("/api/user/:id/report"), async ({ request }) => {
        body = await request.json();
        return HttpResponse.json({ success: true }, { status: 201 });
      }),
    );
    const user = userEvent.setup();
    renderProfile();
    await user.click(await screen.findByRole("button", { name: "More actions for @grace" }));
    await user.click(await screen.findByRole("menuitem", { name: "Report @grace" }));
    const dialog = await screen.findByRole("dialog", { name: "Report @grace" });
    await user.click(within(dialog).getByRole("button", { name: "Send report" }));
    expect(within(dialog).getByRole("alert")).toHaveTextContent("Choose a reason.");
    await user.click(within(dialog).getByLabelText(/^Spam/));
    await user.type(within(dialog).getByLabelText(/Details/), "Same link 40 times");
    await user.click(within(dialog).getByRole("button", { name: "Send report" }));
    await waitFor(() => expect(body).toEqual({ reason: "Spam: Same link 40 times" }));
  });

  describe("first reveal (header and posts render together)", () => {
    const servePosts = (wait: number | "infinite") =>
      server.use(
        http.get(apiPath(`/api/post/user/${otherUser.handler}`), async () => {
          await delay(wait);
          return HttpResponse.json({
            user: makeProfile(),
            posts: [makePost({ content: "first page post" })],
            nextCursor: null,
          });
        }),
      );

    /** Renders the profile with its posts request already in flight, as navigation starts it. */
    const renderWithPostsInFlight = () => {
      serveProfile(makeProfile());
      const queryClient = createTestQueryClient();
      void queryClient.prefetchInfiniteQuery(userPostsQuery(otherUser.handler, "posts"));
      return renderPosts(<Profile />, { path: `/${otherUser.handler}`, route: "/:handler", queryClient });
    };

    it("keeps the skeleton until the in-flight posts arrive, then shows both", async () => {
      servePosts(120);
      const { queryClient } = renderWithPostsInFlight();
      await waitFor(() => expect(queryClient.getQueryData(queryKeys.users.profile(otherUser.handler))).toBeDefined());
      expect(screen.queryByRole("heading", { level: 2, name: "Grace Hopper" })).not.toBeInTheDocument();

      expect(await screen.findByText("first page post")).toBeInTheDocument();
      expect(screen.getByRole("heading", { level: 2, name: "Grace Hopper" })).toBeInTheDocument();
    });

    it("shows the header anyway when the posts take too long", async () => {
      servePosts("infinite");
      renderWithPostsInFlight();
      expect(await screen.findByRole("heading", { level: 2, name: "Grace Hopper" })).toBeInTheDocument();
      expect(screen.queryByText("first page post")).not.toBeInTheDocument();
    });
  });
});
