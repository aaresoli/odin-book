/**
 * Review R2-02: work started in one session must not touch the next session's cache.
 */
import type { ReactNode } from "react";
import { describe, expect, it } from "vitest";
import { act, renderHook, waitFor } from "@testing-library/react";
import { QueryClientProvider } from "@tanstack/react-query";
import { HttpResponse, delay, http } from "msw";
import { apiFetch } from "../shared/api/authenticatedFetch";
import { ApiError } from "../shared/api/ApiError";
import { startNewSessionEpoch } from "../shared/api/session";
import { useSessionMutation } from "../shared/api/useSessionMutation";
import { server } from "./mocks/server";
import { TOKEN_KEY, apiPath } from "./mocks/fixtures";
import { createTestQueryClient } from "./utils";

const LEAK_KEY = ["posts", "bookmarks", ""] as const;

const deferred = () => {
  let reject: (reason: unknown) => void = () => undefined;
  const promise = new Promise<never>((_resolve, rej) => {
    reject = rej;
  });
  return { promise, reject };
};

const renderMutation = (pending: Promise<never>) => {
  const queryClient = createTestQueryClient();
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
  );
  const { result } = renderHook(
    () =>
      useSessionMutation<never, Error, void, { previous: string }>({
        mutationFn: () => pending,
        onMutate: () => ({ previous: "user A's bookmarks" }),
        // Simulates an optimistic rollback writing the previous user's data back.
        onError: (_error, _vars, context) => queryClient.setQueryData(LEAK_KEY, context?.previous),
      }),
    { wrapper },
  );
  return { queryClient, result };
};

describe("useSessionMutation", () => {
  it("runs callbacks while the session is unchanged", async () => {
    const pending = deferred();
    const { queryClient, result } = renderMutation(pending.promise);
    act(() => result.current.mutate());
    pending.reject(new Error("boom"));
    await waitFor(() => expect(result.current.isError).toBe(true));
    expect(queryClient.getQueryData(LEAK_KEY)).toBe("user A's bookmarks");
  });

  it("drops callbacks of a mutation that settles after the session changed", async () => {
    const pending = deferred();
    const { queryClient, result } = renderMutation(pending.promise);
    act(() => result.current.mutate());

    // Logout + login as someone else (what AuthProvider.resetCache does).
    act(() => {
      startNewSessionEpoch();
      queryClient.clear();
    });
    pending.reject(new Error("late failure"));

    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(queryClient.getQueryData(LEAK_KEY)).toBeUndefined();
  });
});

describe("apiFetch and the session signal", () => {
  it("aborts requests that are still in flight when the session ends", async () => {
    localStorage.setItem(TOKEN_KEY, "test-token");
    server.use(
      http.get(apiPath("/api/post/slow"), async () => {
        await delay(5_000);
        return HttpResponse.json({ ok: true });
      }),
    );
    const request = apiFetch("/api/post/slow");
    startNewSessionEpoch();
    await expect(request).rejects.toBeInstanceOf(ApiError);
    await expect(request).rejects.toMatchObject({ code: "aborted" });
  });
});
