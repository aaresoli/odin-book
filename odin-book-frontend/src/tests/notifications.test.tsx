import { beforeEach, describe, expect, it } from "vitest";
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import type { CountResponse, NotificationsResponse } from "@shared/types";
import Notifications from "../pages/Notifications";
import { unreadLabel } from "../features/notifications/unreadLabel";
import { queryKeys } from "../shared/api/queryKeys";
import { renderWithProviders } from "./utils";
import { server } from "./mocks/server";
import { apiPath, regularUser, TOKEN_KEY } from "./mocks/fixtures";
import { makeNotification, otherUser } from "./mocks/socialHandlers";

describe("unread labels", () => {
  it("say 99+ above 99, as the server stops counting at 100", () => {
    expect(unreadLabel(0)).toBe("");
    expect(unreadLabel(99)).toBe(" (99 unread)");
    expect(unreadLabel(100)).toBe(" (99+ unread)");
  });
});

const page = (overrides: Partial<NotificationsResponse> = {}): NotificationsResponse => ({
  notifications: [
    makeNotification({
      id: "n1",
      type: "QUOTE",
      post: { id: "q1", content: "Worth a read", authorHandler: otherUser.handler },
    }),
    makeNotification({
      id: "n2",
      type: "LIKE",
      post: { id: "p1", content: "My post", authorHandler: regularUser.handler },
    }),
    makeNotification({ id: "n3", type: "FOLLOW", post: null, isRead: true }),
  ],
  nextCursor: null,
  unreadCount: 2,
  allRead: false,
  ...overrides,
});

describe("Notifications", () => {
  beforeEach(() => localStorage.setItem(TOKEN_KEY, "test-token"));

  it("renders text from type + actor and links posts by their author (D16, FE-29)", async () => {
    server.use(
      http.get(apiPath("/api/user/notifications"), () => HttpResponse.json(page())),
      http.post(apiPath("/api/user/notifications/read-all"), () => HttpResponse.json({ success: true })),
    );
    renderWithProviders(<Notifications />, { initialEntries: ["/notifications"] });
    const quote = await screen.findByRole("link", { name: /Grace Hopper quoted your post/ });
    expect(quote).toHaveAttribute("href", "/grace/status/q1");
    expect(quote).toHaveTextContent("Worth a read");
    expect(screen.getByRole("link", { name: /Grace Hopper liked your post/ })).toHaveAttribute(
      "href",
      "/ada/status/p1",
    );
    expect(screen.getByRole("link", { name: /Grace Hopper followed you/ })).toHaveAttribute("href", "/grace");
    expect(screen.queryByText("stale server text")).not.toBeInTheDocument();
  });

  it("marks everything read once while visible and keeps the new items highlighted", async () => {
    let reads = 0;
    server.use(
      http.get(apiPath("/api/user/notifications"), () => HttpResponse.json(page())),
      http.post(apiPath("/api/user/notifications/read-all"), () => {
        reads += 1;
        return HttpResponse.json({ success: true });
      }),
    );
    const { queryClient } = renderWithProviders(<Notifications />, { initialEntries: ["/notifications"] });
    queryClient.setQueryData<CountResponse>(queryKeys.notifications.unreadCount, { count: 2 });
    await screen.findByRole("link", { name: /quoted your post/ });
    await waitFor(() => expect(reads).toBe(1));
    expect(queryClient.getQueryData<CountResponse>(queryKeys.notifications.unreadCount)).toEqual({ count: 0 });
    // Still highlighted as "New" during this visit even though they're read now.
    expect(screen.getAllByText("New:")).toHaveLength(2);
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(reads).toBe(1);
  });

  it("asks the server for mentions in the Mentions tab, so older ones are found too", async () => {
    const older = makeNotification({
      id: "n9",
      type: "MENTION",
      post: { id: "m1", content: "Older mention", authorHandler: otherUser.handler },
    });
    server.use(
      http.get(apiPath("/api/user/notifications"), ({ request }) => {
        const mentions = new URL(request.url).searchParams.get("filter") === "mentions";
        return HttpResponse.json(page({ unreadCount: 0, allRead: true, ...(mentions && { notifications: [older] }) }));
      }),
    );
    const user = userEvent.setup();
    renderWithProviders(<Notifications />, { initialEntries: ["/notifications"] });
    await screen.findByRole("link", { name: /liked your post/ });
    const tabs = screen.getByRole("tablist", { name: "Notification filters" });
    await user.click(within(tabs).getByRole("tab", { name: "Mentions" }));
    expect(within(tabs).getByRole("tab", { name: "Mentions" })).toHaveAttribute("aria-selected", "true");
    expect(await screen.findByRole("link", { name: /Older mention/ })).toHaveAttribute("href", "/grace/status/m1");
    expect(screen.queryByRole("link", { name: /liked your post/ })).not.toBeInTheDocument();
  });

  it("shows an error with Retry instead of a spinner or the empty state (FE-08)", async () => {
    let fail = true;
    server.use(
      http.get(apiPath("/api/user/notifications"), () =>
        fail
          ? HttpResponse.json({ code: "internal_error", message: "down" }, { status: 500 })
          : HttpResponse.json(page({ notifications: [], unreadCount: 0, allRead: true })),
      ),
    );
    const user = userEvent.setup();
    renderWithProviders(<Notifications />, { initialEntries: ["/notifications"] });
    expect(await screen.findByRole("alert", {}, { timeout: 4000 })).toHaveTextContent("Couldn't load notifications.");
    expect(screen.queryByText("No notifications yet")).not.toBeInTheDocument();
    fail = false;
    await user.click(screen.getByRole("button", { name: "Retry" }));
    expect(await screen.findByText("No notifications yet")).toBeInTheDocument();
  });
});
