import { beforeEach, describe, expect, it, vi } from "vitest";
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { HttpResponse, delay, http } from "msw";
import type { Post, UploadSignResponse } from "@shared/types";
import CreatePost from "../../features/posts/components/CreatePost";
import { useComposerActions } from "../../features/posts/context/ComposerContext";
import { resetUploadAvailability } from "../../features/posts/lib/uploadAvailability";
import { queryKeys } from "../../shared/api/queryKeys";
import { server } from "../mocks/server";
import { uploadCors, uploadPreflight } from "../mocks/uploadPreflight";
import { TOKEN_KEY, apiPath, regularUser } from "../mocks/fixtures";
import { infinite, makePost, viewer } from "../mocks/posts";
import { renderPosts } from "./render";

vi.mock("../../features/auth/context/useAuth", () => ({
  default: () => ({ user: regularUser, status: "authenticated" }),
}));
vi.mock("@/shared/lib/toast", () => ({
  toast: Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn() }),
}));

const UPLOAD_URL = "https://api.cloudinary.com/v1_1/demo/image/upload";
const created = (body: Record<string, unknown>): Post =>
  makePost({
    author: viewer,
    authorId: viewer.id,
    content: (body.content as string) ?? null,
    parentId: (body.parentId as string) ?? null,
  });

const png = () => new File([new Uint8Array([137, 80, 78, 71])], "photo.png", { type: "image/png" });

describe("PostComposer", () => {
  beforeEach(() => {
    localStorage.setItem(TOKEN_KEY, "test-token");
    resetUploadAvailability();
  });

  it("posts the v2 JSON body once, even when Post is clicked twice, and prepends to the feed", async () => {
    const user = userEvent.setup();
    const bodies: unknown[] = [];
    server.use(
      http.post(apiPath("/api/post"), async ({ request }) => {
        const body = (await request.json()) as Record<string, unknown>;
        bodies.push(body);
        await delay(50);
        return HttpResponse.json(created(body), { status: 201 });
      }),
    );
    const { queryClient } = renderPosts(<CreatePost />);
    queryClient.setQueryData(queryKeys.posts.feed("for-you"), infinite([]));
    await user.type(screen.getByLabelText("Post content"), "  Hello there  ");
    const post = screen.getByRole("button", { name: "Post" });
    await user.dblClick(post);
    await waitFor(() => expect(screen.getByLabelText("Post content")).toHaveValue(""));
    expect(bodies).toEqual([{ content: "Hello there" }]);
    const feed = queryClient.getQueryData<{ pages: { posts: Post[] }[] }>(queryKeys.posts.feed("for-you"));
    expect(feed?.pages[0].posts[0]).toMatchObject({
      content: "Hello there",
      feedItemId: expect.stringMatching(/^post:/),
    });
  });

  it("signs, uploads with every signed field and sends publicId + alt text + dimensions", async () => {
    const user = userEvent.setup();
    let signBody: unknown;
    let uploaded: Record<string, string> = {};
    let createBody: Record<string, unknown> = {};
    server.use(
      http.post(apiPath("/api/uploads/sign"), async ({ request }) => {
        signBody = await request.json();
        return HttpResponse.json<UploadSignResponse>({
          uploadUrl: UPLOAD_URL,
          resourceType: "image",
          fields: {
            public_id: "odin-book/u/post/abc",
            timestamp: "1",
            signature: "sig",
            api_key: "key",
            overwrite: "false",
            allowed_formats: "png",
          },
        });
      }),
      uploadPreflight(UPLOAD_URL),
      http.post(UPLOAD_URL, async ({ request }) => {
        const form = await request.formData();
        uploaded = Object.fromEntries(
          [...form.entries()].map(([k, v]) => [k, typeof v === "string" ? v : `file:${v.name}`]),
        );
        return HttpResponse.json(
          {
            public_id: "odin-book/u/post/abc",
            secure_url: "https://res.cloudinary.com/demo/image/upload/abc.png",
            width: 800,
            height: 600,
          },
          uploadCors,
        );
      }),
      http.post(apiPath("/api/post"), async ({ request }) => {
        createBody = (await request.json()) as Record<string, unknown>;
        return HttpResponse.json(created(createBody), { status: 201 });
      }),
    );
    renderPosts(<CreatePost />);
    await user.upload(document.querySelector<HTMLInputElement>("input[type=file]")!, png());
    expect(screen.getByRole("list", { name: "Attached media" })).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Add description to image 1" }));
    const altDialog = await screen.findByRole("dialog", { name: "Image description" });
    await user.type(within(altDialog).getByLabelText("Description"), "A red bicycle");
    await user.click(within(altDialog).getByRole("button", { name: "Save" }));
    await user.click(screen.getByRole("button", { name: "Post" }));

    await waitFor(() => expect(createBody.media).toBeDefined());
    expect(signBody).toEqual({ purpose: "post", resourceType: "image" });
    expect(uploaded).toMatchObject({
      public_id: "odin-book/u/post/abc",
      timestamp: "1",
      signature: "sig",
      api_key: "key",
      overwrite: "false",
      allowed_formats: "png",
      file: expect.stringMatching(/^file:/),
    });
    expect(createBody).toEqual({
      media: [{ publicId: "odin-book/u/post/abc", type: "IMAGE", alt: "A red bicycle", width: 800, height: 600 }],
    });
  });

  it("explains uploads_disabled, keeps the text and disables the media button", async () => {
    const user = userEvent.setup();
    server.use(
      http.post(apiPath("/api/uploads/sign"), () =>
        HttpResponse.json({ code: "uploads_disabled", message: "Uploads are disabled" }, { status: 503 }),
      ),
    );
    renderPosts(<CreatePost />);
    await user.type(screen.getByLabelText("Post content"), "with a photo");
    await user.upload(document.querySelector<HTMLInputElement>("input[type=file]")!, png());
    await user.click(screen.getByRole("button", { name: "Post" }));
    expect(await screen.findByRole("alert")).toHaveTextContent(/uploads are unavailable/i);
    expect(screen.getByLabelText("Post content")).toHaveValue("with a photo");
    // Short name; the reason is the accessible description (WCAG 2.5.3, review R2-03).
    const media = screen.getByRole("button", { name: "Add photos or video" });
    expect(media).toHaveAttribute("aria-disabled", "true");
    expect(media).toHaveAccessibleDescription("Photo and video uploads are unavailable right now.");
  });

  it("rejects unsupported files before uploading", async () => {
    const user = userEvent.setup({ applyAccept: false });
    renderPosts(<CreatePost />);
    await user.upload(
      document.querySelector<HTMLInputElement>("input[type=file]")!,
      new File(["x"], "notes.txt", { type: "text/plain" }),
    );
    expect(screen.queryByRole("list", { name: "Attached media" })).not.toBeInTheDocument();
  });

  it("explains instead of opening the GIF picker when no Giphy key is configured (SEC-23)", async () => {
    const user = userEvent.setup();
    const { toast } = await import("@/shared/lib/toast");
    renderPosts(<CreatePost />);
    // The name keeps the visible "GIF" text; the reason is the description (review R2-03).
    const button = screen.getByRole("button", { name: "Add a GIF" });
    expect(button).toHaveAttribute("aria-disabled", "true");
    expect(button).toHaveAccessibleDescription(/no Giphy API key configured/);
    await user.click(button);
    expect(toast).toHaveBeenCalledWith(expect.stringMatching(/GIFs aren't available/));
    expect(screen.queryByRole("dialog", { name: "Choose a GIF" })).not.toBeInTheDocument();
  });

  it("lets text run over the limit but disables Post and announces the overflow", async () => {
    const user = userEvent.setup();
    renderPosts(<CreatePost />);
    const field = screen.getByLabelText("Post content");
    await user.click(field);
    await user.paste("x".repeat(305));
    expect(field).toHaveValue("x".repeat(305));
    expect(field).toHaveAttribute("aria-invalid", "true");
    expect(screen.getByRole("button", { name: "Post" })).toBeDisabled();
    expect(screen.getByText("-5")).toHaveAttribute("aria-live", "polite");
  });

  it("highlights what is past the limit in a copy hidden from assistive tech", async () => {
    const user = userEvent.setup();
    const { container } = renderPosts(<CreatePost />);
    const field = screen.getByLabelText<HTMLTextAreaElement>("Post content");
    await user.click(field);
    await user.paste(`${"x".repeat(299)} `);
    expect(container.querySelector("mark")).toBeNull();

    await user.paste("yes\n");
    const mark = container.querySelector("mark");
    expect(mark).toHaveTextContent(/^yes$/);
    const mirror = mark?.parentElement;
    expect(mirror).toHaveAttribute("aria-hidden", "true");
    // The same text (plus the line break that keeps its last, empty line).
    expect(mirror?.textContent).toBe(`${field.value}\n`);
    expect(screen.getByText("-3")).toBeInTheDocument();
    expect(field).toHaveFocus();

    await user.keyboard("{Backspace}{Backspace}{Backspace}{Backspace}");
    expect(container.querySelector("mark")).toBeNull();
  });

  it("counts like the API: spaces around the text are free", async () => {
    const user = userEvent.setup();
    renderPosts(<CreatePost />);
    await user.click(screen.getByLabelText("Post content"));
    await user.paste(`  ${"x".repeat(300)}  `);
    expect(screen.getByRole("button", { name: "Post" })).toBeEnabled();
  });

  it("sends replies with parentId and shows who is being replied to", async () => {
    const user = userEvent.setup();
    const parent = makePost();
    let body: Record<string, unknown> = {};
    server.use(
      http.post(apiPath("/api/post"), async ({ request }) => {
        body = (await request.json()) as Record<string, unknown>;
        return HttpResponse.json(created(body), { status: 201 });
      }),
    );
    const { queryClient } = renderPosts(<CreatePost replyTo={parent} />);
    queryClient.setQueryData(queryKeys.posts.detail(parent.id), parent);
    expect(screen.getByText(/Replying to/)).toHaveTextContent("Replying to @grace");
    await user.type(screen.getByPlaceholderText("Write a reply…"), "Agreed");
    await user.click(screen.getByRole("button", { name: "Reply" }));
    await waitFor(() => expect(body).toEqual({ content: "Agreed", parentId: parent.id }));
    await waitFor(() =>
      expect(queryClient.getQueryData<Post>(queryKeys.posts.detail(parent.id))?._count.replies).toBe(2),
    );
  });
});

const OpenComposer = () => {
  const { open } = useComposerActions();
  return (
    <button type="button" onClick={() => open()}>
      open composer
    </button>
  );
};

describe("GlobalComposer", () => {
  beforeEach(() => localStorage.setItem(TOKEN_KEY, "test-token"));

  it("focuses the text field and asks before discarding text; Save draft keeps it per user", async () => {
    const user = userEvent.setup();
    renderPosts(<OpenComposer />);
    await user.click(screen.getByRole("button", { name: "open composer" }));
    const dialog = await screen.findByRole("dialog", { name: "New post" });
    const field = within(dialog).getByLabelText("Post content");
    await waitFor(() => expect(field).toHaveFocus());
    await user.keyboard("draft me");
    await user.keyboard("{Escape}");
    const confirm = await screen.findByRole("alertdialog", { name: "Discard post?" });
    expect(within(confirm).getByRole("button", { name: "Cancel" })).toHaveFocus();
    await user.click(within(confirm).getByRole("button", { name: "Save draft" }));
    await waitFor(() => expect(screen.queryByRole("dialog", { name: "New post" })).not.toBeInTheDocument());
    const stored = JSON.parse(localStorage.getItem(`odin_book:drafts:${regularUser.id}`) ?? "[]") as {
      content: string;
    }[];
    expect(stored.map((d) => d.content)).toEqual(["draft me"]);

    // Reopen and restore it from the Drafts dialog.
    await user.click(screen.getByRole("button", { name: "open composer" }));
    const again = await screen.findByRole("dialog", { name: "New post" });
    await user.click(within(again).getByRole("button", { name: "Drafts" }));
    const drafts = await screen.findByRole("dialog", { name: "Drafts" });
    await user.click(within(drafts).getByRole("button", { name: /draft me/ }));
    await waitFor(() => expect(within(again).getByLabelText("Post content")).toHaveValue("draft me"));
    expect(JSON.parse(localStorage.getItem(`odin_book:drafts:${regularUser.id}`) ?? "[]")).toEqual([]);
  });

  it("closes an empty composer without asking", async () => {
    const user = userEvent.setup();
    renderPosts(<OpenComposer />);
    await user.click(screen.getByRole("button", { name: "open composer" }));
    await screen.findByRole("dialog", { name: "New post" });
    await user.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument();
  });
});
