import { render, waitFor } from "@testing-library/react";
import { QueryClientProvider } from "@tanstack/react-query";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import AuthContext, {
  type AuthContextValue,
} from "../features/auth/context/AuthContext";
import RealtimeProvider from "../features/realtime/context/RealtimeProvider";
import useRealtimeEvents from "../hooks/useRealtimeEvents";
import { createTestQueryClient } from "./utils";

class FakeEventSource {
  static instances: FakeEventSource[] = [];

  readonly listeners = new Map<string, EventListener>();
  closed = false;

  constructor(readonly url: string) {
    FakeEventSource.instances.push(this);
  }

  addEventListener(name: string, listener: EventListener) {
    this.listeners.set(name, listener);
  }

  close() {
    this.closed = true;
  }

  emit(name: string, payload: unknown) {
    this.listeners.get(name)?.(
      new MessageEvent(name, { data: JSON.stringify(payload) }),
    );
  }
}

const authValue: AuthContextValue = {
  user: {
    id: "user-1",
    email: "demo@example.com",
    username: "Demo User",
    handler: "demo",
    avatar: null,
  },
  loading: false,
  error: null,
  login: vi.fn(),
  register: vi.fn(),
  logout: vi.fn(),
  clearError: vi.fn(),
  updateUser: vi.fn(),
};

const Listener = ({ onTyping }: { onTyping: () => void }) => {
  useRealtimeEvents({ onMessageTyping: onTyping });
  return null;
};

describe("RealtimeProvider", () => {
  beforeEach(() => {
    FakeEventSource.instances = [];
    localStorage.setItem("odin_book_token", "test-token");
    vi.stubGlobal("EventSource", FakeEventSource);
  });

  afterEach(() => {
    localStorage.clear();
    vi.unstubAllGlobals();
  });

  it("shares one EventSource across all subscribers", async () => {
    const first = vi.fn();
    const second = vi.fn();
    const queryClient = createTestQueryClient();

    const view = render(
      <QueryClientProvider client={queryClient}>
        <AuthContext.Provider value={authValue}>
          <RealtimeProvider>
            <Listener onTyping={first} />
            <Listener onTyping={second} />
          </RealtimeProvider>
        </AuthContext.Provider>
      </QueryClientProvider>,
    );

    await waitFor(() => expect(FakeEventSource.instances).toHaveLength(1));
    FakeEventSource.instances[0].emit("message:typing", {
      fromUserId: "user-2",
    });

    expect(first).toHaveBeenCalledOnce();
    expect(second).toHaveBeenCalledOnce();
    view.unmount();
    expect(FakeEventSource.instances[0].closed).toBe(true);
  });
});
