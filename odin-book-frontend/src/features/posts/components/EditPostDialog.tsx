import { useId, useRef, useState, type RefObject } from "react";
import type { Post } from "@shared/types";
import { MAX_POST_LENGTH } from "@shared/limits";
import { Modal } from "../../../components/ui/Modal";
import { Button } from "../../../components/ui/Button";
import { getErrorMessage } from "../../../shared/api/ApiError";
import { useEditPost } from "../hooks/usePostMutations";
import { postLength } from "../lib/postLength";
import CharacterCounter from "./CharacterCounter";
import PostTextarea from "./PostTextarea";

interface EditPostDialogProps {
  post: Post;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  returnFocusRef?: RefObject<HTMLElement | null>;
}

/** Edit a post's text. Server errors are shown inline; the post gets an "Edited" label. */
const EditPostDialog = ({ post, open, onOpenChange, returnFocusRef }: EditPostDialogProps) => {
  const [draft, setDraft] = useState(post.content ?? "");
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const counterId = useId();
  const errorId = useId();
  const edit = useEditPost();

  const trimmed = draft.trim();
  const unchanged = trimmed === (post.content ?? "").trim();
  const length = postLength(draft);
  const over = length > MAX_POST_LENGTH;
  const canSave = Boolean(trimmed) && !unchanged && !over && !edit.isPending;

  return (
    <Modal
      open={open}
      onOpenChange={(next) => {
        if (!edit.isPending) onOpenChange(next);
      }}
      title="Edit post"
      maxWidth="sm:max-w-lg"
      mobile="fullscreen"
      initialFocusRef={textareaRef}
      returnFocusRef={returnFocusRef}
    >
      <form
        className="mt-3 flex flex-1 flex-col gap-3"
        onSubmit={(event) => {
          event.preventDefault();
          if (!canSave) return;
          edit.mutate({ post, content: trimmed }, { onSuccess: () => onOpenChange(false) });
        }}
      >
        <PostTextarea
          ref={textareaRef}
          value={draft}
          onChange={(event) => setDraft(event.target.value)}
          rows={5}
          aria-label="Edit post content"
          aria-describedby={`${counterId}${edit.isError ? ` ${errorId}` : ""}`}
          aria-invalid={over || undefined}
          className="field min-h-[140px] resize-y text-[17px] leading-snug"
        />
        {edit.isError && (
          <p id={errorId} role="alert" className="text-sm text-danger">
            {getErrorMessage(edit.error, "Couldn't save your changes.")}
          </p>
        )}
        <div className="flex items-center justify-between gap-3">
          <CharacterCounter id={counterId} length={length} />
          <div className="flex gap-2">
            <Button variant="secondary" size="sm" onClick={() => onOpenChange(false)} disabled={edit.isPending}>
              Cancel
            </Button>
            <Button type="submit" size="sm" disabled={!canSave} loading={edit.isPending} loadingText="Saving">
              Save
            </Button>
          </div>
        </div>
        <p className="text-xs text-muted">Edited posts show an “Edited” label.</p>
      </form>
    </Modal>
  );
};

export default EditPostDialog;
