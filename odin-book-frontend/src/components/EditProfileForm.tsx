import { useEffect, useId, useRef, useState, type ChangeEvent, type FormEvent } from "react";
import { Camera, ImageOff, Info, X } from "lucide-react";
import { toast } from "@/shared/lib/toast";
import type { AuthUser } from "@shared/types";
import { MAX_ABOUT_LENGTH, MAX_USERNAME_LENGTH } from "@shared/limits";
import { updateProfileSchema } from "@shared/schemas/users";
import StyledFormInput from "./StyledFormInput";
import AvatarIcon from "./Avatar";
import { imageSources, profileAvatarWidths, profileBannerWidths } from "../shared/lib/imageSources";
import { Modal } from "./ui/Modal";
import { Button } from "./ui/Button";
import { IconButton } from "./ui/IconButton";
import { ConfirmDialog } from "./ui/ConfirmDialog";
import useAuth from "../features/auth/context/useAuth";
import useEditUserProfile, { type ProfileImageChange } from "../hooks/useEditUserProfile";
import { ACCEPTED_UPLOAD_TYPES, validateUploadFile } from "../shared/api/uploadsApi";
import { getErrorMessage, getFieldErrors, isApiError } from "../shared/api/ApiError";

type FieldName = "username" | "about" | "avatar" | "banner";
type Errors = Partial<Record<FieldName | "general", string>>;

/** A pending image change and what to show for it. A picked file's object URL is revoked when replaced or unmounted. */
const useImageChange = (current: string | null) => {
  const [change, setChange] = useState<ProfileImageChange>(undefined);
  const [fileUrl, setFileUrl] = useState<string | null>(null);
  useEffect(() => {
    if (!fileUrl) return undefined;
    return () => URL.revokeObjectURL(fileUrl);
  }, [fileUrl]);

  const update = (next: ProfileImageChange) => {
    setChange(next);
    setFileUrl(next instanceof File ? URL.createObjectURL(next) : null);
  };
  return { change, update, preview: change === null ? null : (fileUrl ?? current) };
};

interface ImagePickerButtonsProps {
  kind: "avatar" | "banner";
  hasImage: boolean;
  disabled: boolean;
  onPick: (file: File) => void;
  onRemove: () => void;
}

/** Real buttons (keyboard-accessible, UX-04) driving a hidden file input. */
const ImagePickerButtons = ({ kind, hasImage, disabled, onPick, onRemove }: ImagePickerButtonsProps) => {
  const inputRef = useRef<HTMLInputElement>(null);
  const noun = kind === "avatar" ? "profile photo" : "header image";
  return (
    <div className="flex items-center gap-2">
      <IconButton
        label={hasImage ? `Change ${noun}` : `Add ${noun}`}
        icon={<Camera size={18} />}
        disabled={disabled}
        onClick={() => inputRef.current?.click()}
        className="bg-black/60 text-white backdrop-blur-sm hover:bg-black/75"
      />
      {hasImage && (
        <IconButton
          label={`Remove ${noun}`}
          icon={<X size={18} />}
          disabled={disabled}
          onClick={onRemove}
          className="bg-black/60 text-white backdrop-blur-sm hover:bg-black/75"
        />
      )}
      <input
        ref={inputRef}
        type="file"
        accept={ACCEPTED_UPLOAD_TYPES.image.join(",")}
        tabIndex={-1}
        aria-hidden="true"
        className="hidden"
        onChange={(event: ChangeEvent<HTMLInputElement>) => {
          const file = event.target.files?.[0];
          event.target.value = "";
          if (file) onPick(file);
        }}
      />
    </div>
  );
};

interface EditProfileFormProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

/** Edit-profile dialog: banner, avatar, display name and bio (`PATCH /api/user/me`). */
const EditProfileForm = ({ open, onOpenChange }: EditProfileFormProps) => {
  const { user } = useAuth();
  if (!user) return null;
  return (
    <EditProfileDialog
      // Fresh state on every open.
      key={open ? "open" : "closed"}
      user={user}
      open={open}
      onOpenChange={onOpenChange}
    />
  );
};

const EditProfileDialog = ({ user, open, onOpenChange }: EditProfileFormProps & { user: AuthUser }) => {
  const formId = useId();
  const [username, setUsername] = useState(user.username);
  const [about, setAbout] = useState(user.about ?? "");
  const { change: avatar, update: setAvatar, preview: avatarPreview } = useImageChange(user.avatar);
  const { change: banner, update: setBanner, preview: bannerPreview } = useImageChange(user.banner);
  const [errors, setErrors] = useState<Errors>({});
  const [stage, setStage] = useState<"uploading" | "saving" | null>(null);
  const [uploadsDisabled, setUploadsDisabled] = useState(false);
  const [confirmDiscard, setConfirmDiscard] = useState(false);
  const mutation = useEditUserProfile();

  const isDemo = user.isDemo;
  const busy = mutation.isPending;
  const dirty =
    username !== user.username || about !== (user.about ?? "") || avatar !== undefined || banner !== undefined;

  const requestClose = (next: boolean) => {
    if (next) return onOpenChange(true);
    if (busy) return undefined;
    if (dirty) return setConfirmDiscard(true);
    return onOpenChange(false);
  };

  const pick = (kind: "avatar" | "banner") => (file: File) => {
    const problem = validateUploadFile(file, { allowVideo: false });
    setErrors((prev) => ({ ...prev, [kind]: problem ?? undefined }));
    if (problem) return;
    (kind === "avatar" ? setAvatar : setBanner)(file);
  };

  const remove = (kind: "avatar" | "banner") => () => {
    setErrors((prev) => ({ ...prev, [kind]: undefined }));
    const current = kind === "avatar" ? user.avatar : user.banner;
    // Removing a just-picked file goes back to "unchanged" unless there was an image before.
    (kind === "avatar" ? setAvatar : setBanner)(current ? null : undefined);
  };

  const onSubmit = (event: FormEvent) => {
    event.preventDefault();
    if (busy || isDemo) return;
    if (!dirty) {
      onOpenChange(false);
      return;
    }
    const parsed = updateProfileSchema.safeParse({ username, about });
    if (!parsed.success) {
      const fields = parsed.error.flatten().fieldErrors;
      setErrors({ username: fields.username?.[0], about: fields.about?.[0] });
      return;
    }
    setErrors({});
    mutation.mutate(
      {
        username: parsed.data.username !== user.username ? parsed.data.username : undefined,
        about: parsed.data.about !== (user.about ?? "") ? parsed.data.about : undefined,
        avatar,
        banner,
        onStage: setStage,
      },
      {
        onSuccess: () => {
          toast.success("Profile saved");
          onOpenChange(false);
        },
        onError: (error) => {
          setStage(null);
          if (isApiError(error) && error.code === "uploads_disabled") {
            setUploadsDisabled(true);
            setAvatar(undefined);
            setBanner(undefined);
            setErrors({
              general:
                "Image uploads aren't available on this server, so your photo changes were dropped. Save again to keep your other changes.",
            });
            return;
          }
          const fields = getFieldErrors(error);
          setErrors({
            username: fields.username,
            about: fields.about,
            general: fields.username || fields.about ? undefined : getErrorMessage(error),
          });
        },
        onSettled: () => setStage(null),
      },
    );
  };

  const saveLabel = stage === "uploading" ? "Uploading" : "Saving";

  return (
    <>
      <Modal
        open={open}
        onOpenChange={requestClose}
        title="Edit profile"
        mobile="fullscreen"
        maxWidth="sm:max-w-xl"
        headerActions={
          <Button
            type="submit"
            form={formId}
            size="sm"
            variant="contrast"
            loading={busy}
            loadingText={saveLabel}
            disabled={isDemo}
          >
            Save
          </Button>
        }
      >
        <form id={formId} onSubmit={onSubmit} noValidate className="mt-2">
          {isDemo && (
            <p className="mb-3 flex items-start gap-2 rounded-lg border border-border bg-surface px-3 py-2.5 text-sm text-muted">
              <Info size={16} aria-hidden="true" className="mt-0.5 shrink-0 text-accent-ink" />
              The demo account is shared, so its profile can&apos;t be edited. Create your own account to customise
              yours.
            </p>
          )}
          <fieldset disabled={busy || isDemo} className="min-w-0">
            <legend className="sr-only">Images</legend>
            <div className="relative -mx-4 aspect-3/1 bg-surface-raised sm:-mx-5">
              {bannerPreview && (
                <img
                  {...imageSources(bannerPreview, profileBannerWidths, "(min-width: 640px) 576px, 100vw")}
                  alt=""
                  className="h-full w-full object-cover"
                />
              )}
              <div className="absolute inset-0 grid place-items-center bg-black/25">
                <ImagePickerButtons
                  kind="banner"
                  hasImage={Boolean(bannerPreview)}
                  disabled={busy || isDemo || uploadsDisabled}
                  onPick={pick("banner")}
                  onRemove={remove("banner")}
                />
              </div>
            </div>
            <div className="relative -mt-10 ml-1 h-[88px] w-[88px] rounded-full border-4 border-bg bg-bg sm:-mt-12 sm:h-[112px] sm:w-[112px]">
              {avatarPreview ? (
                <img
                  {...imageSources(avatarPreview, profileAvatarWidths, "(min-width: 640px) 104px, 80px")}
                  alt=""
                  className="h-full w-full rounded-full object-cover"
                />
              ) : (
                <span className="block h-full w-full [&>svg]:h-full [&>svg]:w-full">
                  <AvatarIcon size={104} />
                </span>
              )}
              <div className="absolute inset-0 grid place-items-center rounded-full bg-black/30">
                <ImagePickerButtons
                  kind="avatar"
                  hasImage={Boolean(avatarPreview)}
                  disabled={busy || isDemo || uploadsDisabled}
                  onPick={pick("avatar")}
                  onRemove={remove("avatar")}
                />
              </div>
            </div>
            {(errors.avatar || errors.banner) && (
              <p role="alert" className="mt-2 text-sm text-danger-ink">
                {errors.banner ?? errors.avatar}
              </p>
            )}
            {uploadsDisabled && !errors.general && (
              <p className="mt-2 flex items-center gap-2 text-sm text-muted">
                <ImageOff size={16} aria-hidden="true" /> Image uploads are turned off on this server.
              </p>
            )}
          </fieldset>
          <fieldset disabled={busy || isDemo} className="min-w-0">
            <legend className="sr-only">About you</legend>
            <StyledFormInput
              label="Name"
              name="username"
              value={username}
              onChange={(value) => {
                setUsername(value);
                if (errors.username) setErrors((prev) => ({ ...prev, username: undefined }));
              }}
              maxLength={MAX_USERNAME_LENGTH}
              error={errors.username}
            />
            <StyledFormInput
              label="Bio"
              name="about"
              value={about}
              onChange={(value) => {
                setAbout(value);
                if (errors.about) setErrors((prev) => ({ ...prev, about: undefined }));
              }}
              maxLength={MAX_ABOUT_LENGTH}
              isTextArea
              error={errors.about}
            />
          </fieldset>
          {errors.general && (
            <p
              role="alert"
              className="mt-4 rounded-lg border border-danger/40 bg-danger/10 px-3 py-2.5 text-sm text-danger-ink-soft"
            >
              {errors.general}
            </p>
          )}
        </form>
      </Modal>
      <ConfirmDialog
        open={confirmDiscard}
        onOpenChange={setConfirmDiscard}
        title="Discard changes?"
        description="Your profile edits haven't been saved."
        confirmLabel="Discard"
        onConfirm={() => {
          setConfirmDiscard(false);
          onOpenChange(false);
        }}
      />
    </>
  );
};

export default EditProfileForm;
