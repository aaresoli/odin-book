import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import PostComposer from "../features/posts/components/PostComposer";
import { renderWithProviders } from "./utils";

const mocks = vi.hoisted(() => ({
  upload: vi.fn(),
  createPost: vi.fn(),
}));

vi.mock("../features/auth/context/useAuth", () => ({
  default: () => ({
    user: { id: "user-1", username: "Test User", handler: "test", avatar: null },
  }),
}));

vi.mock("../shared/api/uploadsApi", () => ({
  uploadFilesToCloudinary: mocks.upload,
}));

vi.mock("../features/posts/hooks/useCreatePostMutation", () => ({
  default: () => ({
    mutateAsync: mocks.createPost,
    isPending: false,
    error: null,
  }),
}));

describe("Post composer", () => {
  beforeEach(() => {
    mocks.upload.mockReset();
    mocks.createPost.mockReset();
    URL.createObjectURL = vi.fn(() => "blob:test-preview");
    URL.revokeObjectURL = vi.fn();
  });

  it("shows an upload error, keeps the draft, and never creates the post", async () => {
    mocks.upload.mockRejectedValue(new Error("Media upload failed"));
    renderWithProviders(<PostComposer />);

    await userEvent.setup().type(screen.getByRole("textbox", { name: "Post content" }), "A post with a photo");
    fireEvent.change(screen.getByLabelText("Upload images or videos"), {
      target: { files: [new File(["pixels"], "photo.png", { type: "image/png" })] },
    });
    await userEvent.setup().click(screen.getByRole("button", { name: "Post" }));

    expect(await screen.findByRole("alert")).toHaveTextContent("Media upload failed");
    expect(screen.getByRole("textbox", { name: "Post content" })).toHaveValue("A post with a photo");
    expect(mocks.createPost).not.toHaveBeenCalled();
    await waitFor(() => expect(screen.getByRole("button", { name: "Post" })).toBeEnabled());
  });

  it("does not submit a second post while media is uploading", async () => {
    let finishUpload: (value: []) => void = () => {};
    mocks.upload.mockImplementation(
      () => new Promise<[]>((resolve) => { finishUpload = resolve; }),
    );
    mocks.createPost.mockResolvedValue({ id: "post-1" });
    renderWithProviders(<PostComposer />);

    fireEvent.change(screen.getByLabelText("Upload images or videos"), {
      target: { files: [new File(["pixels"], "photo.png", { type: "image/png" })] },
    });
    const form = screen.getByRole("button", { name: "Post" }).closest("form");
    expect(form).not.toBeNull();
    fireEvent.submit(form!);
    fireEvent.submit(form!);

    expect(mocks.upload).toHaveBeenCalledTimes(1);
    expect(screen.getByRole("button", { name: "Uploading" })).toBeDisabled();
    finishUpload([]);
    await waitFor(() => expect(mocks.createPost).toHaveBeenCalledTimes(1));
  });
});
