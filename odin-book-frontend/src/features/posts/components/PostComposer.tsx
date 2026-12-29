import {
  forwardRef,
  useCallback,
  useEffect,
  useId,
  useImperativeHandle,
  useRef,
  useState,
  type ChangeEvent,
  type FormEvent,
} from "react";
import { useNavigate } from "react-router-dom";
import { toast } from "@/shared/lib/toast";
import { FileText, ImageIcon, Smile, X } from "lucide-react";
import type { Post } from "@shared/types";
import { MAX_ALT_LENGTH, MAX_POST_LENGTH, MAX_POST_MEDIA } from "@shared/limits";
import GifIcon from "../../../components/GifIcon";
import { Button } from "../../../components/ui/Button";
import { IconButton } from "../../../components/ui/IconButton";
import { Modal } from "../../../components/ui/Modal";
import { getErrorMessage, isApiError, isAbortError } from "../../../shared/api/ApiError";
import { resourceTypeOf, validateUploadFile } from "../../../shared/api/uploadsApi";
import { cn } from "../../../shared/lib/cn";
import useAuth from "../../auth/context/useAuth";
import { useCreatePost } from "../hooks/useCreatePost";
import { addDraft } from "../hooks/useDrafts";
import { markUploadsUnavailable, useUploadsUnavailable } from "../lib/uploadAvailability";
import CharacterCounter from "./CharacterCounter";
import { GIPHY_UNAVAILABLE_REASON, isGiphyConfigured } from "../../../shared/lib/giphyConfig";
import { EmojiPicker, GifPicker, type PickedGif } from "./ComposerPickers";
import DraftsDialog from "./DraftsDialog";
import { postLength } from "../lib/postLength";
import { postPath } from "../lib/postPath";
import PostTextarea from "./PostTextarea";
import QuoteCard from "./QuoteCard";
import UserAvatar from "./UserAvatar";

interface Attachment {
  key: string;
  file: File;
  preview: string;
  kind: "IMAGE" | "VIDEO";
  alt: string;
}

export interface ComposerStatus {
  canSubmit: boolean;
  pending: boolean;
  submitLabel: string;
}

export interface PostComposerHandle {
  focus: () => void;
  /** Text, media, a GIF or an upload in progress. */
  isDirty: () => boolean;
  /** Closes an open emoji/GIF popover; `true` if one was open. */
  closePopover: () => boolean;
  /** Saves the current text as a draft; `true` if something was saved. */
  saveDraft: () => boolean;
}

export interface PostComposerProps {
  /** Reply target: shows "Replying to @handle" (and, in the modal, the post itself). */
  replyTo?: Post | null;
  /** @deprecated pass `replyTo`; an id alone can't show the reply context. */
  parentId?: string | null;
  quotedPost?: Post | null;
  placeholderText?: string;
  showAvatar?: boolean;
  /** `modal`: inside the global composer dialog (the header holds the Post button on phones). */
  variant?: "inline" | "modal";
  className?: string;
  /** @deprecated use `className`. */
  containerClassName?: string;
  onSuccess?: (post: Post) => void | Promise<void>;
  onQuotedPostClear?: () => void;
  initialContent?: string;
  /** Lets a parent render its own submit button (`form={formId}`). */
  formId?: string;
  onStatusChange?: (status: ComposerStatus) => void;
}

const newKey = () =>
  typeof crypto !== "undefined" && "randomUUID" in crypto ? crypto.randomUUID() : `${Date.now()}-${Math.random()}`;

/**
 * Post / reply / quote composer.
 *
 * - One mutation covers uploads + create (FE-10): no double submit, progress per attachment,
 *   uploads aborted when the composer goes away, uploaded assets reused on retry.
 * - Media via a real button (UX-04, FE-07: no shared ids), alt text per image (UX-30), at most
 *   4 attachments including a GIF, type/size checked before upload. `uploads_disabled` and the
 *   demo account disable the media button with an explanation (GIFs still work).
 * - Text may exceed the limit; the ring turns amber/red and Post is disabled (UX-32, UX-26).
 * - Emoji are inserted at the caret (FE-33); text drafts per user (FE-11).
 */
const PostComposer = forwardRef<PostComposerHandle, PostComposerProps>(
  (
    {
      replyTo = null,
      parentId: legacyParentId = null,
      quotedPost = null,
      placeholderText,
      showAvatar = true,
      variant = "inline",
      className,
      containerClassName,
      onSuccess,
      onQuotedPostClear,
      initialContent = "",
      formId: formIdProp,
      onStatusChange,
    },
    ref,
  ) => {
    const { user } = useAuth();
    const navigate = useNavigate();
    const uploadsUnavailable = useUploadsUnavailable();
    const parentId = replyTo?.id ?? legacyParentId ?? null;

    const [content, setContent] = useState(initialContent);
    const [attachments, setAttachments] = useState<Attachment[]>([]);
    const [gif, setGif] = useState<PickedGif | null>(null);
    const [progress, setProgress] = useState<Record<string, number>>({});
    const [popover, setPopover] = useState<"emoji" | "gif" | null>(null);
    const [altKey, setAltKey] = useState<string | null>(null);
    const [draftsOpen, setDraftsOpen] = useState(false);
    const [error, setError] = useState<string | null>(null);

    const generatedFormId = useId();
    const formId = formIdProp ?? generatedFormId;
    const counterId = useId();
    const errorId = useId();
    const mediaReasonId = useId();
    const gifReasonId = useId();
    const textareaRef = useRef<HTMLTextAreaElement>(null);
    const fileInputRef = useRef<HTMLInputElement>(null);
    const popoverRef = useRef<HTMLDivElement>(null);
    const toolbarRef = useRef<HTMLDivElement>(null);
    const caretRef = useRef<{ start: number; end: number } | null>(null);

    const create = useCreatePost({
      onProgress: (key, fraction) => setProgress((current) => ({ ...current, [key]: fraction })),
    });

    const mediaCount = attachments.length + (gif ? 1 : 0);
    const slotsLeft = MAX_POST_MEDIA - mediaCount;
    const length = postLength(content);
    const over = length > MAX_POST_LENGTH;
    const hasBody = content.trim().length > 0 || mediaCount > 0 || Boolean(quotedPost);
    const pending = create.isPending;
    const canSubmit = hasBody && !over && !pending;
    const uploading = pending && attachments.some((item) => (progress[item.key] ?? 0) < 1);
    const submitLabel = parentId ? "Reply" : "Post";

    const isDemo = Boolean(user?.isDemo);
    const mediaDisabledReason = isDemo
      ? `The demo account can't upload photos or videos.${isGiphyConfigured ? " GIFs still work." : ""}`
      : uploadsUnavailable
        ? "Photo and video uploads are unavailable right now."
        : slotsLeft <= 0
          ? `You can attach up to ${MAX_POST_MEDIA} items.`
          : null;
    const gifDisabledReason = isGiphyConfigured ? null : GIPHY_UNAVAILABLE_REASON;

    useEffect(() => {
      onStatusChange?.({ canSubmit, pending, submitLabel });
    }, [canSubmit, onStatusChange, pending, submitLabel]);

    // Free object URLs when attachments go away.
    const previewsRef = useRef<string[]>([]);
    useEffect(() => {
      const current = attachments.map((item) => item.preview);
      previewsRef.current.filter((url) => !current.includes(url)).forEach((url) => URL.revokeObjectURL(url));
      previewsRef.current = current;
    }, [attachments]);
    useEffect(() => () => previewsRef.current.forEach((url) => URL.revokeObjectURL(url)), []);

    // Auto-grow the textarea. Empty: its natural (rows) height, without reading layout, so
    // mounting the composer doesn't force a synchronous layout of the page.
    useEffect(() => {
      const textarea = textareaRef.current;
      if (!textarea) return;
      if (!content) {
        textarea.style.height = "";
        return;
      }
      textarea.style.height = "auto";
      textarea.style.height = `${textarea.scrollHeight}px`;
    }, [content]);

    // Close popovers on outside pointer down.
    useEffect(() => {
      if (!popover) return undefined;
      const onPointerDown = (event: PointerEvent) => {
        const target = event.target as Node;
        if (popoverRef.current?.contains(target) || toolbarRef.current?.contains(target)) return;
        setPopover(null);
      };
      document.addEventListener("pointerdown", onPointerDown);
      return () => document.removeEventListener("pointerdown", onPointerDown);
    }, [popover]);

    // In the dialog the picker sits in the scrollable body (an absolutely positioned popover would be
    // clipped by the dialog's overflow); bring it into view when it opens.
    useEffect(() => {
      if (popover && variant === "modal") popoverRef.current?.scrollIntoView({ block: "nearest" });
    }, [popover, variant]);

    const saveDraftNow = useCallback(
      (): boolean => Boolean(user && content.trim() && addDraft(user.id, content)),
      [content, user],
    );

    useImperativeHandle(
      ref,
      () => ({
        focus: () => textareaRef.current?.focus(),
        isDirty: () => content.trim().length > 0 || mediaCount > 0 || pending,
        closePopover: () => {
          if (!popover) return false;
          setPopover(null);
          return true;
        },
        saveDraft: saveDraftNow,
      }),
      [content, mediaCount, pending, popover, saveDraftNow],
    );

    const reset = () => {
      setContent("");
      setAttachments([]);
      setGif(null);
      setProgress({});
      setError(null);
      setPopover(null);
      if (fileInputRef.current) fileInputRef.current.value = "";
    };

    const addFiles = (event: ChangeEvent<HTMLInputElement>) => {
      const files = Array.from(event.target.files ?? []);
      event.target.value = "";
      if (files.length === 0) return;
      const problems: string[] = [];
      const accepted: Attachment[] = [];
      for (const file of files) {
        const problem = validateUploadFile(file);
        if (problem) {
          problems.push(problem);
          continue;
        }
        if (accepted.length >= slotsLeft) {
          problems.push(`You can attach up to ${MAX_POST_MEDIA} items.`);
          break;
        }
        accepted.push({
          key: newKey(),
          file,
          preview: URL.createObjectURL(file),
          kind: resourceTypeOf(file) === "video" ? "VIDEO" : "IMAGE",
          alt: "",
        });
      }
      if (accepted.length) setAttachments((current) => [...current, ...accepted]);
      if (problems.length)
        toast.error(problems[0], problems.length > 1 ? { description: problems.slice(1).join(" ") } : undefined);
      setError(null);
    };

    const removeAttachment = (key: string) => {
      setAttachments((current) => current.filter((item) => item.key !== key));
      create.forget(key);
    };

    const insertEmoji = (emoji: string) => {
      const textarea = textareaRef.current;
      const caret = caretRef.current ?? {
        start: textarea?.selectionStart ?? content.length,
        end: textarea?.selectionEnd ?? content.length,
      };
      const next = content.slice(0, caret.start) + emoji + content.slice(caret.end);
      const position = caret.start + emoji.length;
      setContent(next);
      caretRef.current = { start: position, end: position };
      requestAnimationFrame(() => {
        textarea?.focus();
        textarea?.setSelectionRange(position, position);
      });
    };

    const rememberCaret = () => {
      const textarea = textareaRef.current;
      if (textarea) caretRef.current = { start: textarea.selectionStart, end: textarea.selectionEnd };
    };

    const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
      event.preventDefault();
      if (!canSubmit) return;
      setError(null);
      create.mutate(
        {
          content,
          parentId,
          quotedPostId: quotedPost?.id ?? null,
          media: attachments.map(({ key, file, alt }) => ({ key, file, alt })),
          gif: gif ? { url: gif.url, alt: gif.alt, width: gif.width, height: gif.height } : null,
        },
        {
          onSuccess: (post) => {
            reset();
            onQuotedPostClear?.();
            toast.success(post.parentId ? "Your reply was sent" : "Your post was sent", {
              action: { label: "View", onClick: () => void navigate(postPath(post)) },
            });
            void onSuccess?.(post);
          },
          onError: (err) => {
            if (isAbortError(err)) return;
            if (isApiError(err) && err.code === "uploads_disabled") {
              markUploadsUnavailable();
              setError("Photo and video uploads are unavailable right now. Remove the media to post your text.");
              return;
            }
            setError(getErrorMessage(err, "Couldn't send your post. Please try again."));
          },
        },
      );
    };

    const editingAlt = attachments.find((item) => item.key === altKey) ?? null;
    const placeholder = placeholderText ?? (parentId ? "Write a reply…" : "Share a thought…");

    return (
      <section
        className={cn(
          containerClassName ??
            className ??
            (variant === "inline" ? "flex gap-3 border-b border-border px-4 pb-2 pt-3" : "flex gap-3"),
        )}
      >
        {showAvatar && user && (
          <div className="shrink-0 pt-1">
            <UserAvatar user={user} size={40} />
          </div>
        )}

        <form
          id={formId}
          onSubmit={handleSubmit}
          className="relative flex min-w-0 flex-1 flex-col"
          aria-busy={pending || undefined}
        >
          {variant === "modal" && replyTo && (
            <div className="mb-3 flex gap-2 text-[15px]">
              <div className="min-w-0">
                <p className="truncate">
                  <span className="font-bold text-fg">{replyTo.author.username}</span>{" "}
                  <span className="text-muted">@{replyTo.author.handler}</span>
                </p>
                {replyTo.content && (
                  <p className="line-clamp-3 whitespace-pre-wrap wrap-break-word text-fg">{replyTo.content}</p>
                )}
              </div>
            </div>
          )}
          {replyTo && (
            <p className="mb-1 text-[15px] text-muted">
              Replying to <span className="text-accent-ink">@{replyTo.author.handler}</span>
            </p>
          )}

          <PostTextarea
            ref={textareaRef}
            aria-label="Post content"
            aria-describedby={`${counterId}${error ? ` ${errorId}` : ""}`}
            aria-invalid={over || undefined}
            className="min-h-[56px] w-full resize-none overflow-hidden bg-transparent py-2 text-xl leading-7 text-fg outline-hidden placeholder:text-muted focus-visible:outline-hidden"
            rows={1}
            placeholder={placeholder}
            value={content}
            readOnly={pending}
            onChange={(event) => setContent(event.target.value)}
            onSelect={rememberCaret}
            onBlur={rememberCaret}
          />

          {attachments.length > 0 && (
            <ul
              className={cn("mt-2 grid gap-2", attachments.length > 1 ? "grid-cols-2" : "grid-cols-1")}
              aria-label="Attached media"
            >
              {attachments.map((item, index) => {
                const fraction = progress[item.key];
                const label = `${item.kind === "VIDEO" ? "Video" : "Image"} ${index + 1}`;
                return (
                  <li key={item.key} className="relative overflow-hidden rounded-2xl border border-border bg-surface">
                    {item.kind === "VIDEO" ? (
                      <video
                        src={item.preview}
                        className="max-h-[320px] w-full object-cover"
                        muted
                        playsInline
                        controls
                        aria-label={label}
                      />
                    ) : (
                      <img src={item.preview} alt={item.alt || label} className="max-h-[320px] w-full object-cover" />
                    )}
                    <div className="absolute left-2 top-2 flex gap-1">
                      <IconButton
                        label={`Remove ${label.toLowerCase()}`}
                        icon={<X size={16} />}
                        size="sm"
                        className="bg-black/75 text-white hover:bg-black/90"
                        onClick={() => removeAttachment(item.key)}
                        disabled={pending}
                      />
                    </div>
                    {item.kind === "IMAGE" && (
                      <button
                        type="button"
                        onClick={() => setAltKey(item.key)}
                        disabled={pending}
                        className="absolute bottom-2 left-2 rounded-full bg-black/75 px-2.5 py-1 text-xs font-bold text-white hover:bg-black/90 disabled:opacity-60"
                        aria-label={
                          item.alt
                            ? `Edit description for ${label.toLowerCase()}`
                            : `Add description to ${label.toLowerCase()}`
                        }
                      >
                        {item.alt ? "ALT ✓" : "+ ALT"}
                      </button>
                    )}
                    {fraction !== undefined && pending && (
                      <div className="absolute inset-x-0 bottom-0 h-1 bg-black/60">
                        <div
                          role="progressbar"
                          aria-label={`Uploading ${label.toLowerCase()}`}
                          aria-valuemin={0}
                          aria-valuemax={100}
                          aria-valuenow={Math.round(fraction * 100)}
                          className="h-full bg-accent transition-[width]"
                          style={{ width: `${Math.round(fraction * 100)}%` }}
                        />
                      </div>
                    )}
                  </li>
                );
              })}
            </ul>
          )}

          {gif && (
            <div className="relative mt-2 w-fit max-w-full overflow-hidden rounded-2xl border border-border">
              <img src={gif.previewUrl} alt={gif.alt} className="max-h-[260px] w-auto" />
              <IconButton
                label="Remove GIF"
                icon={<X size={16} />}
                size="sm"
                className="absolute left-2 top-2 bg-black/75 text-white hover:bg-black/90"
                onClick={() => setGif(null)}
                disabled={pending}
              />
            </div>
          )}

          {quotedPost && (
            <div className="relative">
              <QuoteCard post={quotedPost} static />
              {onQuotedPostClear && (
                <IconButton
                  label="Remove quoted post"
                  icon={<X size={16} />}
                  size="sm"
                  className="absolute right-2 top-5 bg-black/75 text-white hover:bg-black/90"
                  onClick={onQuotedPostClear}
                  disabled={pending}
                />
              )}
            </div>
          )}

          {error && (
            <p id={errorId} role="alert" className="mt-2 text-sm text-danger">
              {error}
            </p>
          )}

          <div className="mt-2 flex items-center justify-between gap-2 border-t border-border pt-2">
            <div ref={toolbarRef} className="-ml-2 flex items-center">
              {mediaDisabledReason && (
                <span id={mediaReasonId} className="sr-only">
                  {mediaDisabledReason}
                </span>
              )}
              <IconButton
                label="Add photos or video"
                title={mediaDisabledReason ?? undefined}
                aria-describedby={mediaDisabledReason ? mediaReasonId : undefined}
                icon={<ImageIcon size={20} />}
                tone="accent"
                aria-disabled={mediaDisabledReason ? true : undefined}
                className={cn(mediaDisabledReason && "cursor-not-allowed opacity-40 hover:bg-transparent")}
                disabled={pending}
                onClick={() => {
                  if (mediaDisabledReason) {
                    toast(mediaDisabledReason);
                    return;
                  }
                  fileInputRef.current?.click();
                }}
              />
              <input
                ref={fileInputRef}
                type="file"
                multiple
                accept="image/jpeg,image/png,image/webp,image/gif,image/avif,image/heic,video/mp4,video/webm,video/quicktime"
                onChange={addFiles}
                className="sr-only"
                tabIndex={-1}
                aria-hidden="true"
              />
              {gifDisabledReason && (
                <span id={gifReasonId} className="sr-only">
                  {gifDisabledReason}
                </span>
              )}
              {/* The name keeps the visible "GIF" text (WCAG 2.5.3); the reason is the description (R2-03). */}
              <IconButton
                label="Add a GIF"
                title={gifDisabledReason ?? undefined}
                aria-describedby={gifDisabledReason ? gifReasonId : undefined}
                icon={<GifIcon size={20} />}
                tone="accent"
                aria-expanded={gifDisabledReason ? undefined : popover === "gif"}
                aria-haspopup={gifDisabledReason ? undefined : "dialog"}
                aria-disabled={gifDisabledReason ? true : undefined}
                className={cn(gifDisabledReason && "cursor-not-allowed opacity-40 hover:bg-transparent")}
                disabled={pending || (slotsLeft <= 0 && !gif)}
                onClick={() => {
                  if (gifDisabledReason) {
                    toast(gifDisabledReason);
                    return;
                  }
                  setPopover((current) => (current === "gif" ? null : "gif"));
                }}
              />
              <IconButton
                label="Add emoji"
                icon={<Smile size={20} />}
                tone="accent"
                aria-expanded={popover === "emoji"}
                aria-haspopup="dialog"
                disabled={pending}
                onClick={() => {
                  rememberCaret();
                  setPopover((current) => (current === "emoji" ? null : "emoji"));
                }}
              />
              <IconButton
                label="Drafts"
                icon={<FileText size={20} />}
                tone="accent"
                aria-haspopup="dialog"
                disabled={pending}
                onClick={() => setDraftsOpen(true)}
              />
            </div>

            <div className="flex items-center gap-3">
              <CharacterCounter id={counterId} length={length} />
              <Button
                type="submit"
                size="sm"
                disabled={!canSubmit}
                loading={pending}
                loadingText={uploading ? "Uploading" : "Posting"}
                className={cn("px-4", variant === "modal" && "hidden sm:inline-flex")}
              >
                {submitLabel}
              </Button>
            </div>
          </div>

          {popover && (
            // Escape closes the popover from anywhere inside it (focus is in its search field/grid).
            // eslint-disable-next-line jsx-a11y/no-noninteractive-element-interactions
            <div
              ref={popoverRef}
              role="dialog"
              aria-label={popover === "gif" ? "Choose a GIF" : "Choose an emoji"}
              className={cn(
                "rounded-2xl border border-border bg-bg",
                variant === "modal"
                  ? "relative mt-2 w-fit max-w-full"
                  : "absolute left-0 top-full z-30 mt-1 shadow-elevated",
                popover === "gif" && "w-[min(360px,calc(100vw-2rem))] p-3",
              )}
              onKeyDown={(event) => {
                if (event.key === "Escape") {
                  event.stopPropagation();
                  setPopover(null);
                }
              }}
            >
              {popover === "gif" ? (
                <GifPicker
                  onPick={(picked) => {
                    setGif(picked);
                    setPopover(null);
                    textareaRef.current?.focus();
                  }}
                />
              ) : (
                <EmojiPicker onPick={insertEmoji} />
              )}
            </div>
          )}
        </form>

        {editingAlt && (
          <AltTextDialog
            attachment={editingAlt}
            onClose={() => setAltKey(null)}
            onSave={(alt) => {
              setAttachments((current) =>
                current.map((item) => (item.key === editingAlt.key ? { ...item, alt } : item)),
              );
              setAltKey(null);
            }}
          />
        )}
        <DraftsDialog
          open={draftsOpen}
          onOpenChange={setDraftsOpen}
          currentText={content}
          onUse={(text) => {
            setContent(text);
            setDraftsOpen(false);
            requestAnimationFrame(() => textareaRef.current?.focus());
          }}
          onSaved={() => setContent("")}
        />
      </section>
    );
  },
);
PostComposer.displayName = "PostComposer";

interface AltTextDialogProps {
  attachment: Attachment;
  onClose: () => void;
  onSave: (alt: string) => void;
}

/** Image description editor (UX-30). */
const AltTextDialog = ({ attachment, onClose, onSave }: AltTextDialogProps) => {
  const [value, setValue] = useState(attachment.alt);
  const fieldId = useId();
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  return (
    <Modal
      open
      onOpenChange={(open) => !open && onClose()}
      title="Image description"
      description="Describe the image for people who use screen readers or can't see it."
      maxWidth="sm:max-w-md"
      mobile="fullscreen"
      initialFocusRef={textareaRef}
    >
      <form
        className="mt-4 flex flex-col gap-3"
        onSubmit={(event) => {
          event.preventDefault();
          event.stopPropagation();
          onSave(value.trim());
        }}
      >
        <img src={attachment.preview} alt="" className="max-h-[220px] w-full rounded-xl object-contain" />
        <label htmlFor={fieldId} className="text-sm font-semibold text-fg">
          Description
        </label>
        <textarea
          id={fieldId}
          ref={textareaRef}
          value={value}
          maxLength={MAX_ALT_LENGTH}
          rows={4}
          onChange={(event) => setValue(event.target.value)}
          className="field resize-y"
        />
        <div className="flex items-center justify-between text-sm text-muted">
          <span>
            {value.length}/{MAX_ALT_LENGTH}
          </span>
          <Button type="submit" size="sm">
            Save
          </Button>
        </div>
      </form>
    </Modal>
  );
};

export default PostComposer;
