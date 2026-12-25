import { useCallback, useId, useRef, useState } from "react";
import { Modal } from "../../../components/ui/Modal";
import { Button } from "../../../components/ui/Button";
import { useComposer } from "../context/ComposerContext";
import PostComposer, { type ComposerStatus, type PostComposerHandle } from "./PostComposer";

/**
 * The app-wide composer dialog ("n", sidebar Post button, Reply, Quote).
 *
 * - Focus starts in the text field (UX-09); on phones it's full screen with Post in the header.
 * - Escape first closes an open emoji/GIF picker; closing with unsent text asks
 *   "Save draft / Discard / Cancel" instead of silently dropping it (UX-09).
 * - Removing the quoted post keeps the text (FE-33).
 */
const GlobalComposer = () => {
  const { isOpen, close, quotedPost, replyTo, setQuotedPost } = useComposer();
  const composerRef = useRef<PostComposerHandle>(null);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [status, setStatus] = useState<ComposerStatus>({ canSubmit: false, pending: false, submitLabel: "Post" });
  const formId = useId();

  const requestClose = useCallback(() => {
    if (composerRef.current?.isDirty()) setConfirmOpen(true);
    else close();
  }, [close]);

  const title = replyTo ? "Reply" : quotedPost ? "Quote post" : "New post";

  return (
    <>
      <Modal
        open={isOpen}
        onOpenChange={(open) => {
          if (!open) requestClose();
        }}
        title={title}
        hideTitle
        maxWidth="sm:max-w-xl"
        mobile="fullscreen"
        onEscapeKeyDown={(event) => {
          if (composerRef.current?.closePopover()) event.preventDefault();
        }}
        headerActions={
          <Button
            type="submit"
            form={formId}
            size="sm"
            className="sm:hidden"
            disabled={!status.canSubmit}
            loading={status.pending}
          >
            {status.submitLabel}
          </Button>
        }
      >
        <div className="mt-2">
          <PostComposer
            ref={composerRef}
            variant="modal"
            formId={formId}
            onStatusChange={setStatus}
            replyTo={replyTo}
            quotedPost={quotedPost}
            onQuotedPostClear={() => setQuotedPost(null)}
            onSuccess={() => close()}
          />
        </div>
      </Modal>

      <Modal
        open={confirmOpen}
        onOpenChange={setConfirmOpen}
        title="Discard post?"
        description="Your text and attachments will be lost. You can save the text as a draft instead."
        role="alertdialog"
        hideCloseButton
        mobile="center"
        maxWidth="sm:max-w-sm"
      >
        <div className="mt-6 flex flex-col gap-3">
          <Button
            size="lg"
            block
            onClick={() => {
              composerRef.current?.saveDraft();
              setConfirmOpen(false);
              close();
            }}
          >
            Save draft
          </Button>
          <Button
            variant="danger"
            size="lg"
            block
            onClick={() => {
              setConfirmOpen(false);
              close();
            }}
          >
            Discard
          </Button>
          <Button variant="secondary" size="lg" block onClick={() => setConfirmOpen(false)} data-autofocus="">
            Cancel
          </Button>
        </div>
      </Modal>
    </>
  );
};

export default GlobalComposer;
