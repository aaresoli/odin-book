import { beforeEach, describe, expect, it, vi } from "vitest";
import { act, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import type { ConversationsResponse, Message, MessagesResponse } from "@shared/types";
import MessageThread from "../features/messages/components/MessageThread";
import ConversationList from "../features/messages/components/ConversationList";
import RealtimeProvider from "../features/realtime/RealtimeProvider";
import { renderWithProviders } from "./utils";
import { server } from "./mocks/server";
import { FakeEventSource } from "./mocks/eventSource";
import { apiPath, regularUser, TOKEN_KEY } from "./mocks/fixtures";
import { makeMessage, otherUser } from "./mocks/socialHandlers";

vi.mock("../features/auth/context/useAuth", () => ({
  default: () => ({ user: regularUser, status: "authenticated" }),
}));

const partner = { ...otherUser };
const mine = (id: string, content: string, extra: Partial<Message> = {}) =>
  makeMessage({
    id,
    content,
    senderId: regularUser.id,
    recipientId: partner.id,
    sender: { id: regularUser.id, username: regularUser.username, handler: regularUser.handler, avatar: null },
    recipient: { ...partner },
    isRead: false,
    ...extra,
  });

const serveThread = (pages: Record<string, MessagesResponse>) =>
  server.use(
    http.get(apiPath(`/api/messages/${partner.id}`), ({ request }) => {
      const cursor = new URL(request.url).searchParams.get("cursor") ?? "";
      return HttpResponse.json(pages[cursor]);
    }),
  );

const renderThread = () =>
  renderWithProviders(
    <RealtimeProvider getTicket={() => Promise.resolve("ticket")}>
      <MessageThread partner={partner} />
    </RealtimeProvider>,
    { initialEntries: [`/messages/${partner.handler}`] },
  );

const log = () => screen.getByRole("log", { name: `Messages with ${partner.username}` });

describe("MessageThread", () => {
  beforeEach(() => localStorage.setItem(TOKEN_KEY, "test-token"));

  it("loads older pages on demand and keeps chronological order (FE-18)", async () => {
    serveThread({
      "": { messages: [makeMessage({ id: "m3", content: "third" }), mine("m4", "fourth")], nextCursor: "c1" },
      c1: { messages: [makeMessage({ id: "m1", content: "first" }), mine("m2", "second")], nextCursor: null },
    });
    const user = userEvent.setup();
    renderThread();
    await within(await screen.findByRole("log")).findByText("fourth");
    expect(screen.queryByText("first")).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Load older messages" }));
    await within(log()).findByText("first");
    const texts = within(log())
      .getAllByText(/^(first|second|third|fourth)$/)
      .map((node) => node.textContent);
    expect(texts).toEqual(["first", "second", "third", "fourth"]);
    expect(screen.getByText(/This is the start of your conversation/)).toBeInTheDocument();
  });

  it("marks the thread read only when it has unread incoming messages", async () => {
    let reads = 0;
    server.use(
      http.post(apiPath(`/api/messages/${partner.id}/read`), () => {
        reads += 1;
        return HttpResponse.json({ success: true, readAt: new Date().toISOString() });
      }),
    );
    serveThread({
      "": { messages: [makeMessage({ id: "m1", content: "unread hi", isRead: false })], nextCursor: null },
    });
    renderThread();
    await screen.findByText("unread hi");
    await waitFor(() => expect(reads).toBe(1));
    await new Promise((resolve) => setTimeout(resolve, 30));
    expect(reads).toBe(1);
  });

  it("does not call read when everything is already read", async () => {
    let reads = 0;
    server.use(
      http.post(apiPath(`/api/messages/${partner.id}/read`), () => {
        reads += 1;
        return HttpResponse.json({ success: true, readAt: new Date().toISOString() });
      }),
    );
    serveThread({ "": { messages: [makeMessage({ id: "m1", content: "old news" })], nextCursor: null } });
    renderThread();
    await screen.findByText("old news");
    await new Promise((resolve) => setTimeout(resolve, 30));
    expect(reads).toBe(0);
  });

  it("sends with Enter (Shift+Enter = newline), shows a failure with Retry, then delivers", async () => {
    serveThread({ "": { messages: [], nextCursor: null } });
    let attempts = 0;
    let lastBody: unknown;
    server.use(
      http.post(apiPath(`/api/messages/${partner.id}`), async ({ request }) => {
        attempts += 1;
        lastBody = await request.json();
        if (attempts === 1)
          return HttpResponse.json({ code: "internal_error", message: "Server down" }, { status: 500 });
        return HttpResponse.json(mine("srv-1", "hello\nthere"), { status: 201 });
      }),
    );
    const user = userEvent.setup();
    renderThread();
    const box = await screen.findByLabelText("Message text");
    await user.type(box, "hello{Shift>}{Enter}{/Shift}there");
    expect(box).toHaveValue("hello\nthere");
    await user.keyboard("{Enter}");
    expect(box).toHaveValue("");
    expect(await screen.findByText(/Not sent: Server down/)).toBeInTheDocument();
    expect(lastBody).toEqual({ content: "hello\nthere" });

    await user.click(screen.getByRole("button", { name: "Retry" }));
    await waitFor(() => expect(screen.queryByText(/Not sent/)).not.toBeInTheDocument());
    expect(attempts).toBe(2);
    expect(within(log()).getAllByText(/hello/)).toHaveLength(1);
    expect(screen.getByText(/· Sent/)).toBeInTheDocument();
  });

  it("shows live typing, appends incoming messages and flips Sent → Seen on read receipts", async () => {
    const pages: Record<string, MessagesResponse> = { "": { messages: [mine("m1", "ping")], nextCursor: null } };
    serveThread(pages);
    server.use(
      http.post(apiPath(`/api/messages/${partner.id}/read`), () =>
        HttpResponse.json({ success: true, readAt: new Date().toISOString() }),
      ),
    );
    renderThread();
    await screen.findByText("ping");
    expect(screen.getByText(/· Sent/)).toBeInTheDocument();
    await waitFor(() => expect(FakeEventSource.latest()).toBeDefined());
    const stream = FakeEventSource.latest()!;
    act(() => {
      stream.connect(regularUser.id);
      stream.emit("message:typing", { fromUserId: partner.id });
    });
    expect(screen.getByRole("status")).toHaveTextContent("Grace Hopper is typing…");

    const pong = makeMessage({ id: "m2", content: "pong", isRead: false });
    pages[""] = { messages: [mine("m1", "ping"), pong], nextCursor: null };
    act(() => {
      stream.emit("message", { fromUserId: partner.id, messageId: "m2", message: pong });
    });
    expect(await within(log()).findByText("pong")).toBeInTheDocument();
    expect(screen.queryByText(/is typing/)).not.toBeInTheDocument();

    pages[""] = { messages: [mine("m1", "ping", { isRead: true }), { ...pong, isRead: true }], nextCursor: null };
    act(() => stream.emit("message:read", { fromUserId: partner.id, readAt: new Date().toISOString() }));
    expect(await screen.findByText(/· Seen/)).toBeInTheDocument();
  });

  it("disables the composer when either side blocked the other", async () => {
    renderWithProviders(
      <MessageThread
        partner={partner}
        relationship={{
          isSelf: false,
          following: false,
          followedBy: false,
          muting: false,
          blocking: true,
          blockedBy: false,
        }}
      />,
    );
    expect(await screen.findByText("This conversation isn't available")).toBeInTheDocument();
    expect(screen.queryByLabelText("Message text")).not.toBeInTheDocument();
  });
});

describe("ConversationList", () => {
  beforeEach(() => localStorage.setItem(TOKEN_KEY, "test-token"));

  it("links each conversation to /messages/:handle with unread and preview text", async () => {
    server.use(
      http.get(apiPath("/api/messages/conversations"), () =>
        HttpResponse.json<ConversationsResponse>({
          conversations: [
            { user: { ...partner }, lastMessage: makeMessage({ id: "m9", content: "see you" }), unreadCount: 3 },
            {
              user: { id: "44444444-4444-4444-8444-444444444444", username: "Linus", handler: "linus", avatar: null },
              lastMessage: mine("m8", "sent by me"),
              unreadCount: 0,
            },
          ],
          nextCursor: null,
        }),
      ),
      http.get(apiPath("/api/realtime/presence"), () => HttpResponse.json({ online: [partner.id] })),
    );
    renderWithProviders(<ConversationList />);
    const row = await screen.findByRole("link", { name: /Grace Hopper/ });
    expect(row).toHaveAttribute("href", "/messages/grace");
    expect(row).toHaveTextContent("3 unread messages");
    await waitFor(() => expect(row).toHaveTextContent(", online"));
    expect(screen.getByRole("link", { name: /Linus/ })).toHaveTextContent("You: sent by me");
  });

  it("offers to start a conversation when the inbox is empty", async () => {
    renderWithProviders(<ConversationList />);
    expect(await screen.findByRole("heading", { name: "Welcome to your inbox" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Write a message" })).toBeInTheDocument();
  });
});
