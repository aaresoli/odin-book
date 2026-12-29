import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { clearToken, getToken, setToken } from "../shared/api/tokenStorage";
import { TOKEN_KEY } from "./mocks/fixtures";

const block = (...methods: Array<"getItem" | "setItem" | "removeItem">) =>
  methods.forEach((method) =>
    vi.spyOn(Storage.prototype, method).mockImplementation(() => {
      throw new DOMException("Blocked", "SecurityError");
    }),
  );

describe("token storage", () => {
  beforeEach(() => clearToken());
  afterEach(() => vi.restoreAllMocks());

  it("keeps the session of this tab when localStorage is blocked, until logout", () => {
    block("getItem", "setItem", "removeItem");
    expect(getToken()).toBeNull();
    setToken("t1");
    expect(getToken()).toBe("t1");
    clearToken();
    expect(getToken()).toBeNull();
  });

  it("keeps the token when only writing fails, also over an older stored one", () => {
    localStorage.setItem(TOKEN_KEY, "old");
    block("setItem");
    setToken("new");
    expect(getToken()).toBe("new");
  });

  it("does not bring a token back after a logout that could not remove it", () => {
    setToken("t1");
    block("removeItem");
    clearToken();
    expect(getToken()).toBeNull();
  });

  it("follows a logout or login in another tab", () => {
    setToken("t1");
    localStorage.removeItem(TOKEN_KEY); // another tab logged out
    expect(getToken()).toBeNull();

    localStorage.setItem(TOKEN_KEY, "t1");
    block("setItem");
    setToken("t2"); // only in this tab's memory
    localStorage.removeItem(TOKEN_KEY);
    expect(getToken()).toBeNull();
  });
});
