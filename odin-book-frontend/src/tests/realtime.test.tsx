import { afterEach, describe, expect, it, vi } from "vitest";
import { act, render, screen, waitFor } from "@testing-library/react";
import { useState } from "react";
import { http, HttpResponse } from "msw";
import { QueryClientProvider } from "@tanstack/react-query";
import { RealtimeClient } from "../features/realtime/realtimeClient";
import RealtimeProvider from "../features/realtime/RealtimeProvider";
import { useRealtimeEvent, useRealtimeStatus, usePresence } from "../features/realtime/hooks";
import useRealtimeEvents from "../hooks/useRealtimeEvents";
import { AuthProvider } from "../features/auth/context/AuthProvider";
import useAuth from "../features/auth/context/useAuth";
import { ApiError } from "../shared/api/ApiError";
import { queryKeys } from "../shared/api/queryKeys";
import { createTestQueryClient } from "./utils";
import { FakeEventSource } from "./mocks/eventSource";
import { server } from "./mocks/server";
import { apiPath, regularUser, TOKEN_KEY } from "./mocks/fixtures";

const flush = () => act(async () => {
  await Promise.resolve();
  await Promise.resolve();
});

describe("RealtimeClient", () => {
  afterEach(() => vi.useRealTimers());

  const makeClient = (getTicket: (signal: AbortSignal) => Promise<string>, extra = {}) => {
    const events: Array<[string, unknown]> = [];
    const statuses: string[] = [];
    const client = new RealtimeClient({
      getTicket,
      createEventSource: (url) => new FakeEventSource(url),
      streamUrl: (ticket) => `http://api/stream?ticket=${ticket}`,
      onEvent: (event, payload) => events.push([event, payload]),
      onStatusChange: (status) => statuses.push(status),
      random: () => 1,
      ...extra,
    });
    return { client, events, statuses };
  };

  it("connects with a fresh ticket and forwards parsed events", async () => {
    const getTicket = vi.fn().mockResolvedValue("t1");
    const { client, events, statuses } = makeClient(getTicket);
    client.start();
    await flush();
    const source = FakeEventSource.latest()!;
    expect(source.url).toBe("http://api/stream?ticket=t1");
    source.connect("u1");
    source.emit("notification", { notificationId: "n1", type: "LIKE" });
    expect(events).toEqual([
      ["connected", { userId: "u1" }],
      ["notification", { notificationId: "n1", type: "LIKE" }],
    ]);
    expect(statuses).toEqual(["connecting", "open"]);
    client.stop();
    expect(source.readyState).toBe(FakeEventSource.CLOSED);
  });

  it("closes the failed stream and reconnects with a NEW ticket after backoff", async () => {
    vi.useFakeTimers();
    let n = 0;
    const getTicket = vi.fn(() => Promise.resolve(`t${++n}`));
    const onReconnected = vi.fn();
    const { client } = makeClient(getTicket, { onReconnected, baseDelayMs: 1000 });
    client.start();
    await vi.advanceTimersByTimeAsync(0);
    const first = FakeEventSource.latest()!;
    first.connect();
    first.fail(); // e.g. backend restarted

    expect(first.readyState).toBe(FakeEventSource.CLOSED);
    expect(client.getStatus()).toBe("reconnecting");
    await vi.advanceTimersByTimeAsync(999);
    expect(FakeEventSource.instances).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(1);
    const second = FakeEventSource.latest()!;
    expect(second).not.toBe(first);
    expect(second.url).toContain("ticket=t2");
    second.connect();
    expect(onReconnected).toHaveBeenCalledTimes(1);
    expect(client.getStatus()).toBe("open");
    client.stop();
  });

  it("backs off exponentially with jitter, capped", () => {
    const { client } = makeClient(vi.fn(), { baseDelayMs: 1000, maxDelayMs: 30_000, random: () => 1 });
    expect([0, 1, 2, 3, 10].map((attempt) => client.nextDelay(attempt))).toEqual([1000, 2000, 4000, 8000, 30_000]);
    const { client: low } = makeClient(vi.fn(), { random: () => 0 });
    expect(low.nextDelay(5)).toBe(250);
  });

  it("keeps retrying when the ticket request fails (API down) and honours Retry-After", async () => {
    vi.useFakeTimers();
    const getTicket = vi
      .fn()
      .mockRejectedValueOnce(new ApiError({ status: 0, code: "network_error", message: "down" }))
      .mockRejectedValueOnce(new ApiError({ status: 429, code: "rate_limited", message: "slow", retryAfter: 30 }))
      .mockResolvedValue("t3");
    const { client } = makeClient(getTicket, { baseDelayMs: 1000 });
    client.start();
    await vi.advanceTimersByTimeAsync(1000);
    expect(getTicket).toHaveBeenCalledTimes(2);
    await vi.advanceTimersByTimeAsync(29_000);
    expect(getTicket).toHaveBeenCalledTimes(2);
    await vi.advanceTimersByTimeAsync(1000);
    expect(getTicket).toHaveBeenCalledTimes(3);
    expect(FakeEventSource.latest()?.url).toContain("ticket=t3");
    client.stop();
  });

  it("stops (no retry loop) when the ticket request is unauthorized", async () => {
    vi.useFakeTimers();
    const getTicket = vi.fn().mockRejectedValue(new ApiError({ status: 401, code: "unauthorized", message: "no" }));
    const onUnauthorized = vi.fn();
    const { client } = makeClient(getTicket, { onUnauthorized });
    client.start();
    await vi.advanceTimersByTimeAsync(60_000);
    expect(getTicket).toHaveBeenCalledTimes(1);
    expect(onUnauthorized).toHaveBeenCalled();
    expect(client.getStatus()).toBe("idle");
  });

  it("reconnects shortly after a shutdown event", async () => {
    vi.useFakeTimers();
    let n = 0;
    const { client } = makeClient(vi.fn(() => Promise.resolve(`t${++n}`)), { baseDelayMs: 100 });
    client.start();
    await vi.advanceTimersByTimeAsync(0);
    const first = FakeEventSource.latest()!;
    first.connect();
    first.emit("shutdown", {});
    expect(first.readyState).toBe(FakeEventSource.CLOSED);
    await vi.advanceTimersByTimeAsync(1000);
    expect(FakeEventSource.latest()).not.toBe(first);
    client.stop();
  });
});

describe("RealtimeProvider", () => {
  const Listener = () => {
    const [typing, setTyping] = useState<string[]>([]);
    const [suffix, setSuffix] = useState("a");
    useRealtimeEvent("message:typing", ({ fromUserId }) => setTyping((prev) => [...prev, `${fromUserId}-${suffix}`]));
    const status = useRealtimeStatus();
    return (
      <div>
        <p data-testid="status">{status}</p>
        <p data-testid="typing">{typing.join(",")}</p>
        <button type="button" onClick={() => setSuffix("b")}>
          change handler
        </button>
      </div>
    );
  };

  const LegacyListener = () => {
    const [presence, setPresence] = useState("");
    useRealtimeEvents({ onPresence: ({ userId, online }) => setPresence(`${userId}:${online}`) });
    return <p data-testid="legacy">{presence}</p>;
  };

  const LogoutButton = () => {
    const { logout } = useAuth();
    return (
      <button type="button" onClick={logout}>
        log out
      </button>
    );
  };

  const renderProvider = (children = <Listener />) => {
    localStorage.setItem(TOKEN_KEY, "test-token");
    const queryClient = createTestQueryClient();
    queryClient.setQueryData(queryKeys.auth.me, regularUser);
    render(
      <QueryClientProvider client={queryClient}>
        <AuthProvider>
          <RealtimeProvider>
            {children}
            <LegacyListener />
            <LogoutButton />
          </RealtimeProvider>
        </AuthProvider>
      </QueryClientProvider>,
    );
    return { queryClient };
  };

  it("opens exactly one stream per tab using a ticket from the API", async () => {
    renderProvider(
      <>
        <Listener />
        <Listener />
      </>,
    );
    await waitFor(() => expect(FakeEventSource.instances).toHaveLength(1));
    expect(FakeEventSource.latest()!.url).toBe("http://localhost:3000/api/realtime/stream?ticket=ticket-1");
    act(() => FakeEventSource.latest()!.connect(regularUser.id));
    expect(screen.getAllByTestId("status")[0]).toHaveTextContent("open");
  });

  it("delivers events to the latest handler and to legacy listeners", async () => {
    renderProvider();
    await waitFor(() => expect(FakeEventSource.instances).toHaveLength(1));
    const source = FakeEventSource.latest()!;
    act(() => source.connect());
    act(() => source.emit("message:typing", { fromUserId: "x" }));
    act(() => screen.getByRole("button", { name: "change handler" }).click());
    act(() => source.emit("message:typing", { fromUserId: "y" }));
    act(() => source.emit("presence", { userId: "z", online: true }));
    expect(screen.getByTestId("typing")).toHaveTextContent("x-a,y-b");
    expect(screen.getByTestId("legacy")).toHaveTextContent("z:true");
  });

  it("invalidates the right caches for notification/message/read events", async () => {
    const { queryClient } = renderProvider();
    await waitFor(() => expect(FakeEventSource.instances).toHaveLength(1));
    const source = FakeEventSource.latest()!;
    act(() => source.connect());
    const seed = [
      queryKeys.notifications.list(),
      queryKeys.notifications.unreadCount,
      queryKeys.messages.conversations,
      queryKeys.messages.unreadCount,
      queryKeys.messages.thread("sender"),
      queryKeys.messages.thread("someone-else"),
      queryKeys.posts.feed("for-you"),
    ];
    for (const key of seed) queryClient.setQueryData(key, { seeded: true });
    const stale = (key: readonly unknown[]) => queryClient.getQueryState(key)?.isInvalidated;

    act(() => source.emit("notification", { notificationId: "n", type: "LIKE" }));
    expect(stale(queryKeys.notifications.list())).toBe(true);
    expect(stale(queryKeys.notifications.unreadCount)).toBe(true);
    expect(stale(queryKeys.messages.conversations)).toBe(false);

    act(() => source.emit("message", { fromUserId: "sender", messageId: "m", message: {} }));
    expect(stale(queryKeys.messages.conversations)).toBe(true);
    expect(stale(queryKeys.messages.unreadCount)).toBe(true);
    expect(stale(queryKeys.messages.thread("sender"))).toBe(true);
    expect(stale(queryKeys.messages.thread("someone-else"))).toBe(false);
    expect(stale(queryKeys.posts.feed("for-you"))).toBe(false);
  });

  it("closes the stream on logout", async () => {
    renderProvider();
    await waitFor(() => expect(FakeEventSource.instances).toHaveLength(1));
    act(() => FakeEventSource.latest()!.connect());
    act(() => screen.getByRole("button", { name: "log out" }).click());
    expect(FakeEventSource.open).toHaveLength(0);
  });

  it("usePresence combines the API snapshot with live presence events", async () => {
    server.use(
      http.get(apiPath("/api/realtime/presence"), ({ request }) => {
        const ids = new URL(request.url).searchParams.get("ids");
        return HttpResponse.json({ online: ids?.includes("a") ? ["a"] : [] });
      }),
    );
    const Presence = () => {
      const online = usePresence(["a", "b"]);
      return <p data-testid="online">{[...online].sort().join(",")}</p>;
    };
    renderProvider(<Presence />);
    await waitFor(() => expect(screen.getByTestId("online")).toHaveTextContent("a"));
    await waitFor(() => expect(FakeEventSource.instances).toHaveLength(1));
    const source = FakeEventSource.latest()!;
    act(() => source.connect());
    act(() => source.emit("presence", { userId: "b", online: true }));
    await waitFor(() => expect(screen.getByTestId("online")).toHaveTextContent("a,b"));
    act(() => source.emit("presence", { userId: "a", online: false }));
    await waitFor(() => expect(screen.getByTestId("online")).toHaveTextContent(/^b$/));
    act(() => source.emit("presence", { userId: "c", online: true }));
    expect(screen.getByTestId("online")).toHaveTextContent(/^b$/);
  });
});
