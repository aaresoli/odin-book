import type { ReactNode } from "react";
import { describe, expect, it, vi } from "vitest";
import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { HttpResponse, http } from "msw";
import Notifications from "../pages/Notifications";
import { server } from "./mocks/server";
import { renderWithProviders } from "./utils";
import type { NotificationItem } from "../shared/types";

vi.mock("../features/auth/context/useAuth", () => ({
  default: () => ({ user: { id: "recipient-1" } }),
}));

vi.mock("../components/VirtualizedPostList", () => ({
  default: ({ items, renderItem }: {
    items: NotificationItem[];
    renderItem: (item: NotificationItem) => ReactNode;
  }) => <div>{items.map((item) => renderItem(item))}</div>,
}));

const makeNotification = (
  type: "LIKE" | "MENTION",
  content: string,
): NotificationItem => ({
  id: `${type}-1`,
  type,
  content,
  isRead: true,
  createdAt: "2026-08-15T12:00:00.000Z",
  actor: { id: "author-1", username: "Author", handler: "author", avatar: null },
  postId: "post-1",
  post: { id: "post-1", content: "A post" },
});

describe("Notifications", () => {
  it("requests mentions from the server when the Mentions tab is selected", async () => {
    localStorage.setItem("odin_book_token", "test-token");
    const requestedTypes: Array<string | null> = [];
    server.use(
      http.get("http://localhost:3000/api/user/notifications", ({ request }) => {
        const type = new URL(request.url).searchParams.get("type");
        requestedTypes.push(type);
        return HttpResponse.json({
          notifications: [
            type === "MENTION"
              ? makeNotification("MENTION", "Mentioned you")
              : makeNotification("LIKE", "Liked your post"),
          ],
          allRead: true,
          nextCursor: null,
        });
      }),
    );

    renderWithProviders(<Notifications />);
    expect(await screen.findByText("Liked your post")).toBeInTheDocument();

    await userEvent.setup().click(screen.getByRole("tab", { name: /mentions/i }));
    expect(await screen.findByText("Mentioned you")).toBeInTheDocument();
    expect(screen.queryByText("Liked your post")).not.toBeInTheDocument();
    expect(requestedTypes).toEqual([null, "MENTION"]);
  });
});
