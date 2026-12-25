import { beforeEach, describe, expect, it, vi } from "vitest";
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { QueryClient, type InfiniteData } from "@tanstack/react-query";
import type { ProfileUser, UserListResponse, UserPostsResponse, UsersResponse } from "@shared/types";
import Settings from "../pages/Settings";
import { AuthProvider } from "../features/auth/context/AuthProvider";
import { patchUserEverywhere } from "../features/social/lib/userCache";
import { queryKeys } from "../shared/api/queryKeys";
import { renderWithProviders } from "./utils";
import { server } from "./mocks/server";
import { apiPath, regularUser, TOKEN_KEY } from "./mocks/fixtures";
import { makeListUser, makeProfile, otherUser } from "./mocks/socialHandlers";

vi.mock("@/shared/lib/toast", () => ({
  toast: Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn(), dismiss: vi.fn() }),
}));

describe("Settings → muted and blocked accounts", () => {
  beforeEach(() => localStorage.setItem(TOKEN_KEY, "test-token"));

  it("lists muted and blocked accounts and removes a row after Unmute / Unblock", async () => {
    let muted = [makeListUser()];
    let blocked = [
      makeListUser({ id: "55555555-5555-4555-8555-555555555555", username: "Mallory", handler: "mallory" }),
    ];
    server.use(
      http.get(apiPath("/api/user/me/muted"), () =>
        HttpResponse.json<UserListResponse>({ users: muted, nextCursor: null }),
      ),
      http.get(apiPath("/api/user/me/blocked"), () =>
        HttpResponse.json<UserListResponse>({ users: blocked, nextCursor: null }),
      ),
      http.delete(apiPath("/api/user/:id/mute"), () => {
        muted = [];
        return HttpResponse.json({ muting: false });
      }),
      http.delete(apiPath("/api/user/:id/block"), () => {
        blocked = [];
        return HttpResponse.json({ blocking: false });
      }),
    );
    const user = userEvent.setup();
    const { queryClient } = renderWithProviders(
      <AuthProvider>
        <Settings />
      </AuthProvider>,
    );
    queryClient.setQueryData(queryKeys.auth.me, regularUser);
    const mutedList = await screen.findByRole("list", { name: "Muted accounts" });
    expect(within(mutedList).getByRole("link", { name: /Grace Hopper/ })).toHaveAttribute("href", "/grace");
    const blockedList = await screen.findByRole("list", { name: "Blocked accounts" });
    expect(within(blockedList).getByText("Mallory")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Unmute @grace" }));
    expect(await screen.findByText("You haven't muted anyone.")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Unblock @mallory" }));
    expect(await screen.findByText("You haven't blocked anyone.")).toBeInTheDocument();
  });

  it("shows a compact error with Retry when a list fails", async () => {
    server.use(
      http.get(apiPath("/api/user/me/blocked"), () =>
        HttpResponse.json({ code: "internal_error", message: "down" }, { status: 500 }),
      ),
    );
    renderWithProviders(
      <AuthProvider>
        <Settings />
      </AuthProvider>,
    );
    expect(await screen.findByText("Couldn't load blocked accounts.", {}, { timeout: 4000 })).toBeInTheDocument();
    await waitFor(() => expect(screen.getByText("You haven't muted anyone.")).toBeInTheDocument());
  });
});

describe("patchUserEverywhere (FE-03)", () => {
  it("updates the user in profiles, plain and paginated lists and profile-tab pages", () => {
    const qc = new QueryClient();
    const id = otherUser.id;
    qc.setQueryData<ProfileUser>(queryKeys.users.profile("grace"), makeProfile());
    qc.setQueryData<UsersResponse>(queryKeys.users.search("gr"), { users: [makeListUser()] });
    qc.setQueryData<InfiniteData<UserListResponse>>(queryKeys.users.followers("ada"), {
      pages: [{ users: [makeListUser(), makeListUser({ id: "other" })], nextCursor: null }],
      pageParams: [null],
    });
    qc.setQueryData<InfiniteData<UserPostsResponse>>(queryKeys.posts.user("grace", "media"), {
      pages: [{ user: makeProfile(), posts: [], nextCursor: null, tab: "media" }],
      pageParams: [null],
    });

    patchUserEverywhere(qc, id, { following: true, followerDelta: 1 });

    expect(qc.getQueryData<ProfileUser>(queryKeys.users.profile("grace"))).toMatchObject({
      relationship: { following: true },
      _count: { followers: 11 },
    });
    expect(qc.getQueryData<UsersResponse>(queryKeys.users.search("gr"))?.users[0].relationship.following).toBe(true);
    const followers = qc.getQueryData<InfiniteData<UserListResponse>>(queryKeys.users.followers("ada"));
    expect(followers?.pages[0].users.map((u) => u.relationship.following)).toEqual([true, false]);
    expect(
      qc.getQueryData<InfiniteData<UserPostsResponse>>(queryKeys.posts.user("grace", "media"))?.pages[0].user
        .relationship.following,
    ).toBe(true);

    patchUserEverywhere(qc, id, { blocking: true, clearFollows: true });
    expect(qc.getQueryData<ProfileUser>(queryKeys.users.profile("grace"))?.relationship).toMatchObject({
      blocking: true,
      following: false,
      followedBy: false,
    });
  });
});
