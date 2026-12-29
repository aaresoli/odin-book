import { beforeEach, describe, expect, it, vi } from "vitest";
import { act, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { HttpResponse, delay, http } from "msw";
import { useQuery } from "@tanstack/react-query";
import { toast } from "@/shared/lib/toast";
import type { LikeStateResponse, Post } from "@shared/types";
import PostCard from "../../features/posts/components/PostCard";
import { queryKeys } from "../../shared/api/queryKeys";
import { server } from "../mocks/server";
import { TOKEN_KEY, apiPath, regularUser } from "../mocks/fixtures";
import { asFeedItem, infinite, makePost, viewer } from "../mocks/posts";
import { renderPosts } from "./render";

vi.mock("../../features/auth/context/useAuth", () => ({
  default: () => ({ user: regularUser, status: "authenticated" }),
}));

const toastError = vi.hoisted(() => vi.fn());
vi.mock("@/shared/lib/toast", () => ({
  toast: Object.assign(vi.fn(), { success: vi.fn(), error: toastError }),
}));

/** Renders the card from the cache, like a real list does. */
const CachedCard = ({ id }: { id: string }) => {
  const { data } = useQuery<Post>({
    queryKey: queryKeys.posts.detail(id),
    queryFn: () => Promise.reject(new Error("no")),
    staleTime: Infinity,
  });
  return data ? <PostCard post={data} /> : null;
};

const location = () => screen.getByTestId("location").textContent;

describe("PostCard", () => {
  beforeEach(() => {
    toastError.mockClear();
    localStorage.setItem(TOKEN_KEY, "test-token");
  });

  it("is a plain article labelled by its author, with a timestamp link and rich text", () => {
    const post = makePost({ editedAt: "2026-11-30T13:00:00.000Z" });
    renderPosts(<PostCard post={post} />);
    const article = screen.getByRole("article", { name: "Grace Hopper" });
    expect(article).not.toHaveAttribute("role", "link");
    expect(article).not.toHaveAttribute("tabindex");
    const time = within(article).getByRole("link", { name: /2026/ });
    expect(time).toHaveAttribute("href", `/grace/status/${post.id}`);
    expect(within(article).getByText("Edited")).toBeInTheDocument();
    expect(within(article).getByRole("link", { name: "#World" })).toHaveAttribute("href", "/tag/world");
    expect(within(article).getByRole("link", { name: "@grace" })).toHaveAttribute("href", "/grace");
    const url = within(article).getByRole("link", { name: "example.com/docs" });
    expect(url).toHaveAttribute("href", "https://example.com/docs");
    expect(url).toHaveAttribute("rel", "noopener noreferrer nofollow ugc");
    expect(url).toHaveAttribute("target", "_blank");
  });

  it("shows who reposted and the unavailable-quote placeholder", () => {
    const post = asFeedItem(makePost({ quotedPostId: "x", quoteUnavailable: true }), {
      ...viewer,
      id: "someone",
      username: "Ada L",
    });
    renderPosts(<PostCard post={post} />);
    expect(screen.getByRole("link", { name: "Ada L reposted" })).toBeInTheDocument();
    expect(screen.getByText("This post is unavailable.")).toBeInTheDocument();
  });

  it("opens the post on a click in empty space, but not from controls", async () => {
    const user = userEvent.setup();
    const post = makePost({ content: "plain text" });
    renderPosts(<PostCard post={post} />);
    await user.click(screen.getByRole("button", { name: /more options/i }));
    await user.keyboard("{Escape}");
    expect(location()).toBe("/");
    await user.click(screen.getByText("plain text"));
    expect(location()).toBe(`/grace/status/${post.id}`);
  });

  it("Enter on Like likes the post (PUT) instead of opening it, and updates every copy", async () => {
    const user = userEvent.setup();
    const post = makePost();
    let calls = 0;
    let respond = () => {};
    const pending = new Promise<void>((resolve) => {
      respond = resolve;
    });
    server.use(
      http.put(apiPath("/api/post/:id/like"), async () => {
        calls += 1;
        await pending;
        return HttpResponse.json<LikeStateResponse>({ liked: true, likeCount: 7 });
      }),
    );
    const { queryClient } = renderPosts(<CachedCard id={post.id} />);
    act(() => {
      queryClient.setQueryData(queryKeys.posts.detail(post.id), post);
      queryClient.setQueryData(queryKeys.posts.feed("for-you"), infinite([asFeedItem(post)]));
    });
    const like = await screen.findByRole("button", { name: "Like, 2 likes" });
    like.focus();
    await user.keyboard("{Enter}");
    // optimistic
    await waitFor(() => expect(screen.getByRole("button", { name: /^like/i })).toHaveAttribute("aria-pressed", "true"));
    // double activation while pending is ignored
    await user.keyboard("{Enter}");
    respond();
    await waitFor(() => expect(screen.getByRole("button", { name: "Like, 7 likes" })).toBeInTheDocument());
    expect(calls).toBe(1);
    expect(location()).toBe("/");
    const feed = queryClient.getQueryData<{ pages: { posts: Post[] }[] }>(queryKeys.posts.feed("for-you"));
    expect(feed?.pages[0].posts[0]._count.likes).toBe(7);
  });

  it("rolls every cache back and toasts when the interaction fails", async () => {
    const user = userEvent.setup();
    const post = makePost({
      viewer: { liked: false, reposted: false, bookmarked: true },
      _count: { likes: 0, replies: 0, reposts: 0, bookmarks: 4, quotes: 0 },
    });
    server.use(
      http.delete(apiPath("/api/post/:id/bookmark"), () =>
        HttpResponse.json({ code: "internal_error", message: "boom" }, { status: 500 }),
      ),
    );
    const { queryClient } = renderPosts(<CachedCard id={post.id} />);
    act(() => {
      queryClient.setQueryData(queryKeys.posts.detail(post.id), post);
      queryClient.setQueryData(queryKeys.posts.bookmarks(""), infinite([post]));
    });
    await user.click(await screen.findByRole("button", { name: "Bookmark, 4 bookmarks" }));
    await waitFor(() => expect(toastError).toHaveBeenCalled());
    expect(screen.getByRole("button", { name: "Bookmark, 4 bookmarks" })).toHaveAttribute("aria-pressed", "true");
    const list = queryClient.getQueryData<{ pages: { posts: Post[] }[] }>(queryKeys.posts.bookmarks(""));
    expect(list?.pages[0].posts[0].viewer.bookmarked).toBe(true);
  });

  it("a failed interaction rolls back only its own post (overlapping requests, review R2-01)", async () => {
    const user = userEvent.setup();
    const counts = { likes: 0, replies: 0, reposts: 0, bookmarks: 0, quotes: 0 };
    const slow = makePost({ content: "slow one", _count: counts });
    const fast = makePost({ content: "fast one", _count: counts });
    server.use(
      http.put(apiPath("/api/post/:id/like"), async ({ params }) => {
        if (params.id === slow.id) {
          await delay(150);
          return HttpResponse.json({ code: "internal_error", message: "boom" }, { status: 500 });
        }
        return HttpResponse.json<LikeStateResponse>({ liked: true, likeCount: 1 });
      }),
    );
    const { queryClient } = renderPosts(
      <>
        <div data-testid="slow">
          <CachedCard id={slow.id} />
        </div>
        <div data-testid="fast">
          <CachedCard id={fast.id} />
        </div>
      </>,
    );
    act(() => {
      queryClient.setQueryData(queryKeys.posts.detail(slow.id), slow);
      queryClient.setQueryData(queryKeys.posts.detail(fast.id), fast);
    });
    const likeIn = (testId: string) => within(screen.getByTestId(testId)).getByRole("button", { name: /^Like/ });

    await user.click(await waitFor(() => likeIn("slow")));
    await user.click(likeIn("fast"));
    await waitFor(() => expect(toastError).toHaveBeenCalled());

    expect(queryClient.getQueryData<Post>(queryKeys.posts.detail(fast.id))).toMatchObject({
      viewer: { liked: true },
      _count: { likes: 1 },
    });
    expect(queryClient.getQueryData<Post>(queryKeys.posts.detail(slow.id))).toMatchObject({
      viewer: { liked: false },
      _count: { likes: 0 },
    });
  });

  it("offers Mute, Block and Report (with a reason) on others' posts and Edit/Delete on own posts", async () => {
    const user = userEvent.setup();
    let reported: unknown = null;
    server.use(
      http.post(apiPath("/api/post/:id/report"), async ({ request }) => {
        reported = await request.json();
        return HttpResponse.json({ success: true }, { status: 201 });
      }),
    );
    const other = makePost();
    const { unmount } = renderPosts(<PostCard post={other} />);
    await user.click(screen.getByRole("button", { name: "More options" }));
    expect(screen.getAllByRole("menuitem").map((item) => item.textContent)).toEqual([
      "Mute @grace",
      "Block @grace",
      "Report post",
      "Copy link",
    ]);
    await user.click(screen.getByRole("menuitem", { name: "Report post" }));
    const dialog = await screen.findByRole("dialog", { name: "Report post" });
    const submit = within(dialog).getByRole("button", { name: "Report" });
    expect(submit).toBeDisabled();
    await user.click(within(dialog).getByRole("radio", { name: /spam/i }));
    await user.click(submit);
    await waitFor(() => expect(reported).toEqual({ reason: "Spam" }));
    expect(location()).toBe("/");
    unmount();

    const own = makePost({ author: viewer, authorId: viewer.id });
    renderPosts(<PostCard post={own} />);
    await user.click(screen.getByRole("button", { name: "More options" }));
    expect(screen.getAllByRole("menuitem").map((item) => item.textContent)).toEqual([
      "Edit post",
      "Delete post",
      "Copy link",
    ]);
  });

  it("mutes the author from the menu, with Undo in the toast", async () => {
    const user = userEvent.setup();
    const calls: string[] = [];
    server.use(
      http.put(apiPath("/api/user/:id/mute"), ({ params }) => {
        calls.push(`PUT ${String(params.id)}`);
        return HttpResponse.json({ muting: true });
      }),
      http.delete(apiPath("/api/user/:id/mute"), ({ params }) => {
        calls.push(`DELETE ${String(params.id)}`);
        return HttpResponse.json({ muting: false });
      }),
    );
    const post = makePost();
    const { unmount } = renderPosts(<PostCard post={post} />);
    await user.click(screen.getByRole("button", { name: "More options" }));
    await user.click(screen.getByRole("menuitem", { name: "Mute @grace" }));
    await waitFor(() =>
      expect(toast).toHaveBeenCalledWith("Muted @grace", expect.objectContaining({ action: expect.anything() })),
    );
    // The card leaves the feed; Undo still works.
    unmount();
    const options = vi.mocked(toast).mock.calls.find(([title]) => title === "Muted @grace")?.[1];
    const action = options?.action as { onClick: () => void } | undefined;
    action?.onClick();
    await waitFor(() => expect(calls).toEqual([`PUT ${post.authorId}`, `DELETE ${post.authorId}`]));
  });

  it("asks before blocking the author; the dialog outlives the card and focus moves to the page", async () => {
    const user = userEvent.setup();
    const post = makePost();
    const blocked = vi.fn();
    let respond = () => {};
    const pending = new Promise<void>((resolve) => {
      respond = resolve;
    });
    server.use(
      http.put(apiPath("/api/user/:id/block"), async ({ params }) => {
        blocked(params.id);
        await pending;
        return HttpResponse.json({ blocking: true });
      }),
    );
    const { queryClient } = renderPosts(
      <main id="content" tabIndex={-1}>
        <CachedCard id={post.id} />
      </main>,
    );
    act(() => {
      queryClient.setQueryData(queryKeys.posts.detail(post.id), post);
    });

    const openDialog = async () => {
      await user.click(await screen.findByRole("button", { name: "More options" }));
      await user.click(screen.getByRole("menuitem", { name: "Block @grace" }));
      return screen.findByRole("alertdialog", { name: "Block @grace?" });
    };
    await user.click(within(await openDialog()).getByRole("button", { name: "Cancel" }));
    await waitFor(() => expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument());
    expect(screen.getByRole("button", { name: "More options" })).toHaveFocus();
    expect(blocked).not.toHaveBeenCalled();

    await user.click(within(await openDialog()).getByRole("button", { name: "Block" }));
    await waitFor(() => expect(blocked).toHaveBeenCalledWith(post.authorId));
    // The post leaves the caches and its card unmounts while the request is still running.
    act(() => {
      queryClient.setQueryData(queryKeys.posts.detail(post.id), null);
    });
    expect(screen.queryByRole("article")).not.toBeInTheDocument();
    expect(screen.getByRole("alertdialog", { name: "Block @grace?" })).toBeInTheDocument();
    respond();
    await waitFor(() => expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument());
    expect(screen.getByRole("main")).toHaveFocus();
    expect(toast).toHaveBeenCalledWith("Blocked @grace");
  });

  it("keeps the post and returns focus to the menu when blocking fails", async () => {
    const user = userEvent.setup();
    server.use(
      http.put(apiPath("/api/user/:id/block"), () =>
        HttpResponse.json({ code: "internal_error", message: "boom" }, { status: 500 }),
      ),
    );
    renderPosts(<PostCard post={makePost()} />);
    await user.click(screen.getByRole("button", { name: "More options" }));
    await user.click(screen.getByRole("menuitem", { name: "Block @grace" }));
    await user.click(within(await screen.findByRole("alertdialog")).getByRole("button", { name: "Block" }));
    await waitFor(() => expect(toastError).toHaveBeenCalledWith("Couldn't block @grace", expect.anything()));
    await waitFor(() => expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument());
    expect(screen.getByRole("button", { name: "More options" })).toHaveFocus();
  });

  it("highlights text past the limit in the edit dialog", async () => {
    const user = userEvent.setup();
    const own = makePost({ author: viewer, authorId: viewer.id, content: "x".repeat(300) });
    renderPosts(<PostCard post={own} />);
    await user.click(screen.getByRole("button", { name: "More options" }));
    await user.click(screen.getByRole("menuitem", { name: "Edit post" }));
    const field = await screen.findByLabelText("Edit post content");
    const dialog = screen.getByRole("dialog", { name: "Edit post" });
    expect(dialog.querySelector("mark")).toBeNull();
    await user.type(field, "{End}abc");
    expect(dialog.querySelector("mark")).toHaveTextContent(/^abc$/);
    expect(within(dialog).getByRole("button", { name: "Save" })).toBeDisabled();
  });

  it("asks before deleting and only then calls DELETE /api/post/:id", async () => {
    const user = userEvent.setup();
    const own = makePost({ author: viewer, authorId: viewer.id });
    const deleted = vi.fn();
    server.use(
      http.delete(apiPath("/api/post/:id"), ({ params }) => {
        deleted(params.id);
        return new HttpResponse(null, { status: 204 });
      }),
    );
    const { queryClient } = renderPosts(<PostCard post={own} />);
    queryClient.setQueryData(queryKeys.posts.feed("for-you"), infinite([asFeedItem(own)]));
    await user.click(screen.getByRole("button", { name: "More options" }));
    await user.click(screen.getByRole("menuitem", { name: "Delete post" }));
    const confirm = await screen.findByRole("alertdialog", { name: "Delete post?" });
    expect(deleted).not.toHaveBeenCalled();
    await user.click(within(confirm).getByRole("button", { name: "Delete" }));
    await waitFor(() => expect(deleted).toHaveBeenCalledWith(own.id));
    await waitFor(() =>
      expect(
        queryClient.getQueryData<{ pages: { posts: Post[] }[] }>(queryKeys.posts.feed("for-you"))?.pages[0].posts,
      ).toHaveLength(0),
    );
    expect(location()).toBe("/");
  });

  it("edits inline: typing in the dialog doesn't open the post, and the server version replaces the cache", async () => {
    const user = userEvent.setup();
    const own = makePost({ author: viewer, authorId: viewer.id, content: "old" });
    server.use(
      http.patch(apiPath("/api/post/:id"), async ({ request }) => {
        const body = (await request.json()) as { content: string };
        return HttpResponse.json<Post>({ ...own, content: body.content, editedAt: "2026-12-01T00:00:00.000Z" });
      }),
    );
    const { queryClient } = renderPosts(<CachedCard id={own.id} />);
    act(() => {
      queryClient.setQueryData(queryKeys.posts.detail(own.id), own);
    });
    await user.click(await screen.findByRole("button", { name: "More options" }));
    await user.click(screen.getByRole("menuitem", { name: "Edit post" }));
    const field = await screen.findByLabelText("Edit post content");
    await user.click(field);
    await user.type(field, "{End} and new{Enter}line");
    await user.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() => expect(screen.getByText(/old and new/)).toBeInTheDocument());
    expect(screen.getByText("Edited")).toBeInTheDocument();
    expect(location()).toBe("/");
  });

  it("opens the composer in reply mode from Reply", async () => {
    const user = userEvent.setup();
    const post = makePost();
    renderPosts(<PostCard post={post} />);
    await user.click(screen.getByRole("button", { name: /^reply/i }));
    const dialog = await screen.findByRole("dialog", { name: "Reply" });
    expect(within(dialog).getByText("@grace", { selector: "span.text-accent-ink" })).toBeInTheDocument();
    expect(within(dialog).getByLabelText("Post content")).toHaveFocus();
  });
});
