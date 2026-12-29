import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { Route, Routes } from "react-router-dom";
import type { Conversation, Message } from "@shared/types";
import MainLayout from "../app/layouts/MainLayout";
import AuthContext, { type AuthContextValue } from "../features/auth/context/AuthContext";
import { ComposerProvider } from "../features/posts/context/ComposerContext";
import RealtimeProvider from "../features/realtime/RealtimeProvider";
import { SM_UP, TWO_PANE_UP } from "../hooks/useMediaQuery";
import Messages from "../pages/Messages";
import { FakeEventSource } from "./mocks/eventSource";
import { apiPath, regularUser, TOKEN_KEY } from "./mocks/fixtures";
import { server } from "./mocks/server";
import { makeMessage, otherUser } from "./mocks/socialHandlers";
import { renderWithProviders } from "./utils";

/** Lets a test set and change the screen width (each query's store is created once per file). */
const media = vi.hoisted(() => {
  const lists = new Map<string, { matches: boolean; listeners: Set<(event: { matches: boolean }) => void> }>();
  const list = (query: string) => {
    if (!lists.has(query)) lists.set(query, { matches: false, listeners: new Set() });
    return lists.get(query)!;
  };
  return {
    list,
    set: (query: string, matches: boolean) => {
      const entry = list(query);
      entry.matches = matches;
      entry.listeners.forEach((listener) => listener({ matches }));
    },
  };
});

const auth = { user: regularUser, status: "authenticated", logout: () => undefined } as unknown as AuthContextValue;

const grace = otherUser;
const linus = { id: "44444444-4444-4444-8444-444444444444", username: "Linus", handler: "linus", avatar: null };

/** A tiny server: who wrote last, what is unread, and which requests were made. */
let conversations: Conversation[];
let thread: Message[];
let listRequests: number;

const setWidth = (width: "phone" | "wide") => {
  media.set(SM_UP, width === "wide");
  media.set(TWO_PANE_UP, width === "wide");
};

const renderAt = (path: string) =>
  renderWithProviders(
    <AuthContext.Provider value={auth}>
      <RealtimeProvider getTicket={() => Promise.resolve("ticket")}>
        <ComposerProvider>
          <Routes>
            <Route path="/" element={<MainLayout />}>
              <Route path="messages" element={<Messages />} />
              <Route path="messages/:handle" element={<Messages />} />
            </Route>
          </Routes>
        </ComposerProvider>
      </RealtimeProvider>
    </AuthContext.Provider>,
    { initialEntries: [path] },
  );

const rows = async () => within(await screen.findByRole("list", { name: "Conversations" })).getAllByRole("link");

describe("two-pane Messages", () => {
  beforeEach(() => {
    localStorage.setItem(TOKEN_KEY, "test-token");
    vi.spyOn(window, "matchMedia").mockImplementation((query) => {
      const entry = media.list(query);
      return {
        media: query,
        matches: entry.matches,
        addEventListener: (_: string, listener: (event: { matches: boolean }) => void) => entry.listeners.add(listener),
      } as unknown as MediaQueryList;
    });
    listRequests = 0;
    thread = [makeMessage({ id: "g1", content: "hello from grace", isRead: false })];
    conversations = [
      {
        user: linus,
        lastMessage: makeMessage({ id: "l1", content: "hi from linus", senderId: linus.id }),
        unreadCount: 0,
      },
      { user: grace, lastMessage: thread[0], unreadCount: 1 },
    ];
    server.use(
      http.get(apiPath("/api/messages/conversations"), () => {
        listRequests += 1;
        return HttpResponse.json({ conversations, nextCursor: null });
      }),
      http.get(apiPath(`/api/messages/${grace.id}`), () => HttpResponse.json({ messages: thread, nextCursor: null })),
      http.post(apiPath(`/api/messages/${grace.id}/read`), () => {
        thread = thread.map((message) => ({ ...message, isRead: true }));
        conversations = conversations.map((c) => (c.user.id === grace.id ? { ...c, unreadCount: 0 } : c));
        return HttpResponse.json({ success: true, readAt: new Date().toISOString() });
      }),
    );
  });
  afterEach(() => {
    act(() => setWidth("phone"));
    vi.restoreAllMocks();
  });

  it("shows the list with an empty pane, then the chosen thread next to it", async () => {
    setWidth("wide");
    renderAt("/messages");
    expect(await screen.findByRole("heading", { name: "Your conversations" })).toBeInTheDocument();
    expect(screen.queryByRole("complementary")).not.toBeInTheDocument();
    const [linusRow, graceRow] = await rows();
    expect(graceRow).toHaveTextContent("1 unread message");
    await userEvent.click(graceRow);

    const log = await screen.findByRole("log");
    expect(await within(log).findByText("hello from grace")).toBeInTheDocument();
    // The list was not rebuilt, marks the open conversation, and comes first in keyboard order.
    expect((await rows())[1]).toBe(graceRow);
    expect(graceRow).toHaveAttribute("aria-current", "page");
    expect(linusRow).not.toHaveAttribute("aria-current");
    expect(graceRow.compareDocumentPosition(log) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(screen.getAllByRole("heading", { level: 1 }).map((h) => h.textContent)).toEqual(["Messages"]);
    expect(screen.queryByRole("button", { name: "Back to messages" })).not.toBeInTheDocument();
    expect(document.title).toContain("Messages with Grace Hopper");
    // Reading the thread clears its badge in the list.
    await waitFor(() => expect(graceRow).not.toHaveTextContent("unread"));
  });

  it("does not bring the badge back when the list was answered before the read", async () => {
    setWidth("wide");
    let answerList = () => {};
    const gate = new Promise<void>((resolve) => (answerList = resolve));
    const stale = conversations;
    let read = false;
    server.use(
      http.get(apiPath("/api/messages/conversations"), async () => {
        await gate;
        return HttpResponse.json({ conversations: stale, nextCursor: null });
      }),
    );
    server.events.on("response:mocked", ({ request }) => {
      if (request.url.endsWith("/read")) read = true;
    });
    renderAt("/messages/grace");
    await waitFor(() => expect(read).toBe(true));
    answerList();
    const graceRow = (await rows())[1];
    await waitFor(() => expect(graceRow).not.toHaveTextContent("unread"));
  });

  it("moves a conversation up when a message arrives", async () => {
    setWidth("wide");
    renderAt("/messages/linus");
    expect((await rows()).map((row) => row.getAttribute("href"))).toEqual(["/messages/linus", "/messages/grace"]);
    await waitFor(() => expect(FakeEventSource.latest()).toBeDefined());
    const stream = FakeEventSource.latest()!;
    const news = makeMessage({ id: "g2", content: "news", isRead: false });
    conversations = [{ user: grace, lastMessage: news, unreadCount: 2 }, conversations[0]];
    act(() => {
      stream.connect(regularUser.id);
      stream.emit("message", { fromUserId: grace.id, messageId: news.id, message: news });
    });
    await waitFor(async () =>
      expect((await rows()).map((row) => row.getAttribute("href"))).toEqual(["/messages/grace", "/messages/linus"]),
    );
    expect((await rows())[0]).toHaveTextContent("2 unread messages");
  });

  it("keeps the phone layout to one pane, without requests for the hidden list", async () => {
    setWidth("phone");
    renderAt("/messages/grace");
    await within(await screen.findByRole("log")).findByText("hello from grace");
    await waitFor(() => expect(thread[0].isRead).toBe(true));
    expect(screen.queryByRole("list", { name: "Conversations" })).not.toBeInTheDocument();
    expect(screen.getByRole("heading", { level: 1, name: "Grace Hopper" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Back to messages" })).toBeInTheDocument();
    expect(listRequests).toBe(0);
  });

  it("keeps a draft when the window is resized across the breakpoint", async () => {
    setWidth("wide");
    renderAt("/messages/grace");
    await userEvent.type(await screen.findByLabelText("Message text"), "half a thought");
    act(() => setWidth("phone"));
    expect(screen.queryByRole("list", { name: "Conversations" })).not.toBeInTheDocument();
    expect(screen.getByLabelText("Message text")).toHaveValue("half a thought");
  });
});
