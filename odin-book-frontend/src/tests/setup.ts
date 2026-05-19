import "@testing-library/jest-dom/vitest";
import { afterAll, afterEach, beforeAll } from "vitest";
import { server } from "./mocks/server";

beforeAll(() => server.listen({ onUnhandledRequest: "warn" }));
afterEach(() => server.resetHandlers());
afterAll(() => server.close());

if (typeof window !== "undefined") {
  if (!window.crypto?.randomUUID) {
    // jsdom 16 doesn't expose randomUUID; polyfill with a simple stub.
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
