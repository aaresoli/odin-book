/** An optimistic update must not cancel a first load: nothing would start it again. */
import type { ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { act, renderHook, waitFor } from "@testing-library/react";
import { QueryClientProvider, useQuery } from "@tanstack/react-query";
import { HttpResponse, http } from "msw";
import { useDeletePost, useEditPost, usePostInteraction } from "../features/posts/hooks/usePostMutations";
import useFollowMutation from "../features/social/hooks/useFollowMutation";
import { queryKeys } from "../shared/api/queryKeys";
import { server } from "./mocks/server";
import { TOKEN_KEY, apiPath, regularUser } from "./mocks/fixtures";
import { infinite, makePost } from "./mocks/posts";
import { createTestQueryClient } from "./utils";

vi.mock("../features/auth/context/useAuth", () => ({
  default: () => ({ user: regularUser, status: "authenticated" }),
}));
vi.mock("@/shared/lib/toast", () => ({ toast: Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn() }) }));

const post = makePost();
/** Resolves on demand, and rejects when cancelled, like a fetch. */
const slowRead = (data: unknown) => {
  let finish = () => {};
  const queryFn = vi.fn(
    ({ signal }: { signal: AbortSignal }) =>
      new Promise((resolve, reject) => {
        finish = () => resolve(data);
        signal.addEventListener("abort", () => reject(new Error("cancelled")));
      }),
  );
  return { queryFn, finish: () => finish() };
};

const useActions = () => {
  const { toggle } = usePostInteraction();
  const edit = useEditPost();
  const remove = useDeletePost();
  const follow = useFollowMutation();
  return {
    like: () => toggle(post, "like"),
    edit: () => edit.mutate({ post, content: "new" }),
    delete: () => remove.mutate(post),
    follow: () => follow.mutate({ userId: post.authorId, handler: "grace", follow: true }),
  };
};

describe("optimistic updates during a first load", () => {
  beforeEach(() => {
    localStorage.setItem(TOKEN_KEY, "test-token");
    server.use(
      http.put(apiPath("/api/post/:id/like"), () => HttpResponse.json({ active: true, count: 3 })),
      http.patch(apiPath("/api/post/:id"), () => HttpResponse.json({ ...post, content: "new" })),
      http.delete(apiPath("/api/post/:id"), () => new HttpResponse(null, { status: 204 })),
    );
  });

  it.each([
    ["like", queryKeys.posts.bookmarks("")],
    ["edit", queryKeys.posts.bookmarks("")],
    ["delete", queryKeys.posts.bookmarks("")],
    ["follow", queryKeys.users.suggested(5)],
    ["follow", queryKeys.posts.user("grace", "posts")],
  ] as const)("%s lets %j finish loading, and still cancels its refresh", async (action, queryKey) => {
    const queryClient = createTestQueryClient();
    const wrapper = ({ children }: { children: ReactNode }) => (
      <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
    );
    const read = slowRead(infinite([]));
    const { result } = renderHook(
      () => ({ list: useQuery({ queryKey, queryFn: read.queryFn }), actions: useActions() }),
      { wrapper },
    );
    const act_ = () =>
      act(async () => {
        result.current.actions[action]();
        await new Promise((resolve) => setTimeout(resolve, 20));
      });

    await act_();
    expect(result.current.list.fetchStatus).toBe("fetching");
    act(() => read.finish());
    await waitFor(() => expect(result.current.list.data).toBeDefined());

    act(() => void result.current.list.refetch());
    await waitFor(() => expect(result.current.list.fetchStatus).toBe("fetching"));
    await act_();
    expect(result.current.list.fetchStatus).toBe("idle");
    expect(read.queryFn).toHaveBeenCalledTimes(2);
  });
});
