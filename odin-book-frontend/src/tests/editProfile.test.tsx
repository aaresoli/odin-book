import { beforeEach, describe, expect, it, vi } from "vitest";
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import type { AuthUser, UploadSignResponse } from "@shared/types";
import EditProfileForm from "../components/EditProfileForm";
import { renderWithProviders } from "./utils";
import { server } from "./mocks/server";
import { uploadCors, uploadPreflight } from "./mocks/uploadPreflight";
import { apiPath, demoUser, regularUser, TOKEN_KEY } from "./mocks/fixtures";

const auth = vi.hoisted(() => ({ user: null as AuthUser | null, setUser: vi.fn() }));
vi.mock("../features/auth/context/useAuth", () => ({
  default: () => ({ user: auth.user, status: "authenticated", setUser: auth.setUser }),
}));
vi.mock("@/shared/lib/toast", () => ({
  toast: Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn(), dismiss: vi.fn() }),
}));

const UPLOAD_URL = "https://api.cloudinary.com/v1_1/demo-cloud/image/upload";
const AVATAR_ID = `odin-book/${regularUser.id}/avatar/7f6c1a52-3d0b-4f5a-9a51-2a3c4b5d6e7f`;

const renderForm = (onOpenChange = vi.fn()) => {
  renderWithProviders(<EditProfileForm open onOpenChange={onOpenChange} />);
  return { onOpenChange, dialog: screen.getByRole("dialog", { name: "Edit profile" }) };
};

const image = () => new File([new Uint8Array([137, 80, 78, 71])], "me.png", { type: "image/png" });

describe("EditProfileForm", () => {
  beforeEach(() => {
    localStorage.setItem(TOKEN_KEY, "test-token");
    auth.user = { ...regularUser, about: "Old bio" };
    auth.setUser.mockClear();
  });

  it("validates with the shared schema before calling the API", async () => {
    let patched = false;
    server.use(http.patch(apiPath("/api/user/me"), () => ((patched = true), HttpResponse.json(regularUser))));
    const user = userEvent.setup();
    const { dialog } = renderForm();
    await user.clear(within(dialog).getByLabelText("Name"));
    await user.click(within(dialog).getByRole("button", { name: "Save" }));
    expect(await within(dialog).findByText("Display name is required")).toBeInTheDocument();
    expect(within(dialog).getByLabelText("Name")).toHaveAttribute("aria-invalid", "true");
    expect(patched).toBe(false);
  });

  it("uploads a new avatar with every signed field, then PATCHes only what changed", async () => {
    const signed: UploadSignResponse = {
      uploadUrl: UPLOAD_URL,
      resourceType: "image",
      fields: {
        public_id: AVATAR_ID,
        timestamp: "1",
        signature: "sig",
        api_key: "key",
        overwrite: "false",
        allowed_formats: "png",
      },
    };
    let signBody: unknown;
    let uploaded: Record<string, FormDataEntryValue> = {};
    let patchBody: unknown;
    server.use(
      http.post(apiPath("/api/uploads/sign"), async ({ request }) => {
        signBody = await request.json();
        return HttpResponse.json(signed);
      }),
      uploadPreflight(UPLOAD_URL),
      http.post(UPLOAD_URL, async ({ request }) => {
        uploaded = Object.fromEntries((await request.formData()).entries());
        return HttpResponse.json({ public_id: AVATAR_ID, secure_url: "https://res.cloudinary.com/x.png" }, uploadCors);
      }),
      http.patch(apiPath("/api/user/me"), async ({ request }) => {
        patchBody = await request.json();
        return HttpResponse.json<AuthUser>({
          ...regularUser,
          about: "New bio",
          avatar: "https://res.cloudinary.com/x.png",
        });
      }),
    );
    const user = userEvent.setup();
    const { dialog, onOpenChange } = renderForm();
    await user.upload(dialog.querySelectorAll<HTMLInputElement>('input[type="file"]')[1], image());
    const bio = within(dialog).getByLabelText("Bio");
    await user.clear(bio);
    await user.type(bio, "New bio");
    await user.click(within(dialog).getByRole("button", { name: "Save" }));

    await waitFor(() => expect(onOpenChange).toHaveBeenCalledWith(false));
    expect(signBody).toEqual({ purpose: "avatar", resourceType: "image" });
    expect(uploaded).toMatchObject({ ...signed.fields });
    expect(uploaded.file).toMatchObject({ size: 4, type: "image/png" });
    expect(patchBody).toEqual({ about: "New bio", avatarPublicId: AVATAR_ID });
    expect(auth.setUser).toHaveBeenCalledWith(expect.objectContaining({ about: "New bio" }));
  });

  it("keeps the form and explains when uploads are disabled (503)", async () => {
    server.use(
      http.post(apiPath("/api/uploads/sign"), () =>
        HttpResponse.json({ code: "uploads_disabled", message: "Uploads are disabled" }, { status: 503 }),
      ),
    );
    const user = userEvent.setup();
    const { dialog, onOpenChange } = renderForm();
    await user.upload(dialog.querySelectorAll<HTMLInputElement>('input[type="file"]')[0], image());
    await user.click(within(dialog).getByRole("button", { name: "Save" }));
    expect(await within(dialog).findByRole("alert")).toHaveTextContent("Image uploads aren't available");
    expect(within(dialog).getByRole("button", { name: "Add header image" })).toBeDisabled();
    expect(onOpenChange).not.toHaveBeenCalledWith(false);
  });

  it("rejects non-image files before uploading", async () => {
    const user = userEvent.setup({ applyAccept: false });
    const { dialog } = renderForm();
    await user.upload(
      dialog.querySelectorAll<HTMLInputElement>('input[type="file"]')[1],
      new File(["x"], "notes.txt", { type: "text/plain" }),
    );
    expect(await within(dialog).findByRole("alert")).toHaveTextContent(
      "notes.txt: unsupported file type. Use JPG, PNG, WebP, GIF.",
    );
  });

  it("asks before discarding unsaved edits", async () => {
    const user = userEvent.setup();
    const { dialog, onOpenChange } = renderForm();
    await user.type(within(dialog).getByLabelText("Bio"), " more");
    await user.keyboard("{Escape}");
    const confirm = await screen.findByRole("alertdialog", { name: "Discard changes?" });
    expect(onOpenChange).not.toHaveBeenCalledWith(false);
    await user.click(within(confirm).getByRole("button", { name: "Discard" }));
    expect(onOpenChange).toHaveBeenCalledWith(false);
  });

  it("is read-only for the demo account", () => {
    auth.user = demoUser;
    const { dialog } = renderForm();
    expect(within(dialog).getByText(/demo account is shared/)).toBeInTheDocument();
    expect(within(dialog).getByRole("button", { name: "Save" })).toBeDisabled();
    expect(within(dialog).getByLabelText("Name")).toBeDisabled();
  });
});
