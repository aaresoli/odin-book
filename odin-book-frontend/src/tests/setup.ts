import "@testing-library/jest-dom/vitest";
import { afterAll, afterEach, beforeAll } from "vitest";
import { cleanup } from "@testing-library/react";
import { server } from "./mocks/server";
import { FakeEventSource } from "./mocks/eventSource";
import { loadMenu } from "../components/ui/lazyMenuLoader";
import { accountDrawerModule, modalModule } from "../components/ui/lazyModules";

// Every request a test makes must be mocked explicitly (MSW handlers or `server.use`).
beforeAll(() => server.listen({ onUnhandledRequest: "error" }));
afterEach(() => {
  cleanup();
  FakeEventSource.reset();
  server.resetHandlers();
  try {
    localStorage.clear();
  } catch {
    // ignore
  }
});
afterAll(() => server.close());

if (typeof window !== "undefined") {
  for (const target of [window, globalThis]) {
    Object.defineProperty(target, "EventSource", { value: FakeEventSource, writable: true, configurable: true });
  }
  if (!window.crypto?.randomUUID) {
    // Some DOM environments lack randomUUID; polyfill with a simple stub.
    Object.defineProperty(window.crypto, "randomUUID", {
      value: () => Math.random().toString(36).slice(2),
    });
  }
  if (!window.IntersectionObserver) {
    class StubObserver {
      observe() {}
      unobserve() {}
      disconnect() {}
      takeRecords() {
        return [];
      }
    }
    // @ts-expect-error global polyfill for tests
    window.IntersectionObserver = StubObserver;
  }
  if (!window.matchMedia) {
    window.matchMedia = (query) =>
      ({
        matches: false,
        media: query,
        onchange: null,
        addListener: () => {},
        removeListener: () => {},
        addEventListener: () => {},
        removeEventListener: () => {},
        dispatchEvent: () => false,
      }) as MediaQueryList;
  }
}

// Menus load Radix on idle in the app (`LazyMenu`); load it up front so tests see the same
// ready state a user does after the first idle period.
await Promise.all([loadMenu(), modalModule.load(), accountDrawerModule.load()]);
