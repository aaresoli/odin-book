import { beforeEach, describe, expect, it, vi } from "vitest";
import { act, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import type { ConversationsResponse, Message, MessagesResponse } from "@shared/types";
import MessageThread from "../features/messages/components/MessageThread";
import ConversationList from "../features/messages/components/ConversationList";
import RealtimeProvider from "../features/realtime/RealtimeProvider";
import { startNewSessionEpoch } from "../shared/api/session";
import { queryKeys } from "../shared/api/queryKeys";
import { toast } from "@/shared/lib/toast";
import { renderWithProviders } from "./utils";
import { server } from "./mocks/server";
import { FakeEventSource } from "./mocks/eventSource";
import { apiPath, regularUser, TOKEN_KEY } from "./mocks/fixtures";
import { makeMessage, otherUser } from "./mocks/socialHandlers";

vi.mock("../features/auth/context/useAuth", () => ({
  default: () => ({ user: regularUser, status: "authenticated" }),
}));

vi.mock("@/shared/lib/toast", () => ({ toast: Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn() }) }));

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

  it("shows one separator per day", async () => {
    serveThread({
      "": {
        messages: [
          makeMessage({ id: "m1", content: "monday", createdAt: "2026-03-02T12:00:00.000Z" }),
          mine("m2", "monday again", { createdAt: "2026-03-02T12:05:00.000Z" }),
          mine("m3", "tuesday", { createdAt: "2026-03-03T12:00:00.000Z" }),
        ],
        nextCursor: null,
      },
    });
    renderThread();
    await within(await screen.findByRole("log")).findByText("tuesday");
    const rows = within(log()).getAllByText(/^(monday|monday again|tuesday)$/);
    const separators = within(log()).getAllByRole("separator");
    expect(separators).toHaveLength(2);
    const follows = (a: Element, b: Element) =>
      Boolean(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING);
    expect(follows(separators[0], rows[0])).toBe(true);
    expect(follows(rows[1], separators[1])).toBe(true);
    expect(follows(separators[1], rows[2])).toBe(true);
  });

  it("merges complete live messages into a paginated thread without reloading its pages", async () => {
    let finishOlderPage = () => {};
    const olderPageGate = new Promise<void>((resolve) => {
      finishOlderPage = resolve;
    });
    const older = makeMessage({ id: "m1", content: "older message" });
    const recent = makeMessage({ id: "m2", content: "recent message" });
    const duringPagination = makeMessage({ id: "m3", content: "during pagination" });
    const afterPagination = makeMessage({ id: "m4", content: "after pagination" });
    const idOnly = makeMessage({ id: "m5", content: "missing from the event" });
    let newest = [recent];
    const getPage = vi.fn(async (cursor: string | null): Promise<MessagesResponse> => {
      if (!cursor) return { messages: newest, nextCursor: "older" };
      await olderPageGate;
      return { messages: [older], nextCursor: null };
    });
    server.use(
      http.get(apiPath(`/api/messages/${partner.id}`), async ({ request }) =>
        HttpResponse.json(await getPage(new URL(request.url).searchParams.get("cursor"))),
      ),
    );

    const user = userEvent.setup();
    renderThread();
    await screen.findByText("recent message");
    await waitFor(() => expect(FakeEventSource.latest()).toBeDefined());
    const stream = FakeEventSource.latest()!;
    act(() => stream.connect(regularUser.id));
    await user.click(screen.getByRole("button", { name: "Load older messages" }));
    await waitFor(() => expect(getPage).toHaveBeenCalledWith("older"));

    act(() => {
      stream.emit("message", { fromUserId: partner.id, messageId: duringPagination.id, message: duringPagination });
      finishOlderPage();
    });
    await within(log()).findByText(duringPagination.content);
    act(() => {
      stream.emit("message", { fromUserId: partner.id, messageId: afterPagination.id, message: afterPagination });
      stream.emit("message", { fromUserId: partner.id, messageId: older.id, message: older });
    });
    const textOrder = () =>
      within(log())
        .getAllByText(/^(older message|recent message|during pagination|after pagination)$/)
        .map((node) => node.textContent);
    expect(textOrder()).toEqual([older.content, recent.content, duringPagination.content, afterPagination.content]);
    expect(getPage.mock.calls).toEqual([[null], ["older"]]);

    newest = [recent, duringPagination, afterPagination, idOnly];
    act(() => stream.emit("message", { fromUserId: partner.id, messageId: idOnly.id }));
    await within(log()).findByText(idOnly.content);
    expect(getPage.mock.calls).toEqual([[null], ["older"], [null], ["older"]]);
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

  describe("a message sent while the thread is being fetched", () => {
    /** Thread requests wait for `release(cursor)`; each answers with what the server had when asked. */
    const gatedThread = () => {
      let stored = [makeMessage({ id: "m2", content: "recent" })];
      const gates: Array<{ cursor: string; open: () => void }> = [];
      let gated = false;
      server.use(
        http.get(apiPath(`/api/messages/${partner.id}`), async ({ request }) => {
          const cursor = new URL(request.url).searchParams.get("cursor") ?? "";
          const answer = cursor
            ? { messages: [makeMessage({ id: "m1", content: "older" })], nextCursor: null }
            : { messages: stored, nextCursor: "c1" };
          if (gated) await new Promise<void>((resolve) => gates.push({ cursor, open: resolve }));
          return HttpResponse.json(answer);
        }),
        http.post(apiPath(`/api/messages/${partner.id}`), () => {
          const sent = mine("srv-1", "just sent");
          stored = [...stored, sent];
          return HttpResponse.json(sent, { status: 201 });
        }),
      );
      return { gates, gate: (on: boolean) => (gated = on) };
    };
    const send = async () => {
      const user = userEvent.setup();
      await user.type(await screen.findByLabelText("Message text"), "just sent{Enter}");
    };
    const settle = () => act(() => new Promise((resolve) => setTimeout(resolve, 50)));

    it("survives an older refetch", async () => {
      const { gates, gate } = gatedThread();
      const { queryClient } = renderThread();
      await screen.findByText("recent");
      gate(true);
      act(() => void queryClient.invalidateQueries({ queryKey: queryKeys.messages.thread(partner.id) }));
      await waitFor(() => expect(gates).toHaveLength(1));
      gate(false);
      await send();
      expect(await screen.findByText(/· Sent/)).toBeInTheDocument();
      gates[0].open();
      await settle();
      expect(within(log()).getAllByText("just sent")).toHaveLength(1);
      expect(queryClient.isFetching()).toBe(0);
    });

    it("survives an older page, which still arrives", async () => {
      const { gates, gate } = gatedThread();
      renderThread();
      await screen.findByText("recent");
      gate(true);
      await userEvent.click(screen.getByRole("button", { name: "Load older messages" }));
      await waitFor(() => expect(gates).toHaveLength(1));
      await send();
      expect(await screen.findByText(/· Sent/)).toBeInTheDocument();
      gates[0].open();
      expect(await screen.findByText("older")).toBeInTheDocument();
      expect(within(log()).getAllByText("just sent")).toHaveLength(1);
    });

    it("survives the first load, which still finishes", async () => {
      const { gates, gate } = gatedThread();
      gate(true);
      renderThread();
      await waitFor(() => expect(gates).toHaveLength(1));
      await send();
      await settle();
      gates[0].open();
      expect(await screen.findByText("recent")).toBeInTheDocument();
      expect(await within(log()).findByText("just sent")).toBeInTheDocument();
    });
  });

  describe("a message that fails after its thread was closed", () => {
    const failLater = () => {
      let fail = () => {};
      const gate = new Promise<void>((resolve) => (fail = resolve));
      serveThread({ "": { messages: [], nextCursor: null } });
      server.use(
        http.post(apiPath(`/api/messages/${partner.id}`), async () => {
          await gate;
          return HttpResponse.json({ code: "internal_error", message: "Server down." }, { status: 500 });
        }),
      );
      return () => fail();
    };
    const sendAndLeave = async () => {
      vi.mocked(toast.error).mockClear();
      const { unmount } = renderThread();
      await userEvent.type(await screen.findByLabelText("Message text"), "important{Enter}");
      unmount();
    };

    it("tells the user and puts the text back in that thread's message box", async () => {
      const fail = failLater();
      await sendAndLeave();
      fail();
      await waitFor(() =>
        expect(toast.error).toHaveBeenCalledWith(
          "Your message to Grace Hopper wasn't sent",
          expect.objectContaining({ description: expect.stringContaining("Server down.") }),
        ),
      );
      renderThread();
      expect(await screen.findByLabelText("Message text")).toHaveValue("important");
    });

    it("fills the message box of a thread that was opened again meanwhile", async () => {
      const fail = failLater();
      await sendAndLeave();
      renderThread();
      fail();
      await waitFor(() => expect(screen.getByLabelText("Message text")).toHaveValue("important"));
    });

    it("stays silent when the session ended", async () => {
      const fail = failLater();
      await sendAndLeave();
      startNewSessionEpoch();
      fail();
      await act(() => new Promise((resolve) => setTimeout(resolve, 50)));
      expect(toast.error).not.toHaveBeenCalled();
      renderThread();
      expect(await screen.findByLabelText("Message text")).toHaveValue("");
    });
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
