import { Trash2 } from "lucide-react";
import { Modal } from "../../../components/ui/Modal";
import { Button } from "../../../components/ui/Button";
import { IconButton } from "../../../components/ui/IconButton";
import { EmptyState } from "../../../components/ui/EmptyState";
import { Time } from "../../../components/ui/Time";
import { useDrafts } from "../hooks/useDrafts";

interface DraftsDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** The composer's current text (can be saved as a draft from here). */
  currentText: string;
  /** Put a draft's text into the composer. */
  onUse: (text: string) => void;
  /** The current text was saved as a draft (the composer clears it). */
  onSaved: () => void;
}

/** Saved text drafts for the signed-in user (FE-11). */
const DraftsDialog = ({ open, onOpenChange, currentText, onUse, onSaved }: DraftsDialogProps) => (
  <Modal open={open} onOpenChange={onOpenChange} title="Drafts" maxWidth="sm:max-w-md">
    {open && <DraftsList currentText={currentText} onUse={onUse} onSaved={onSaved} />}
  </Modal>
);

const DraftsList = ({ currentText, onUse, onSaved }: Omit<DraftsDialogProps, "open" | "onOpenChange">) => {
  const { drafts, saveDraft, removeDraft } = useDrafts();
  const canSave = currentText.trim().length > 0;

  return (
    <div className="mt-3 flex flex-col">
      <Button
        variant="secondary"
        size="sm"
        className="self-start"
        disabled={!canSave}
        onClick={() => {
          if (saveDraft(currentText)) onSaved();
        }}
      >
        Save current text as draft
      </Button>
      {drafts.length === 0 ? (
        <EmptyState
          title="No drafts"
          description="Text you save as a draft shows up here, on this device."
          className="py-8"
        />
      ) : (
        <ul className="mt-3 divide-y divide-border border-t border-border" aria-label="Saved drafts">
          {drafts.map((draft) => (
            <li key={draft.id} className="flex items-start gap-2 py-3">
              <button
                type="button"
                className="min-w-0 flex-1 rounded-lg px-1 text-left hover:bg-surface-hover"
                onClick={() => {
                  // Never lose what's in the composer: it becomes a draft itself.
                  if (canSave && currentText !== draft.content) saveDraft(currentText);
                  removeDraft(draft.id);
                  onUse(draft.content);
                }}
              >
                <span className="line-clamp-3 whitespace-pre-wrap wrap-break-word text-[15px] text-fg">
                  {draft.content}
                </span>
                <span className="mt-1 block text-xs text-muted">
                  Saved <Time value={draft.updatedAt} />
                </span>
              </button>
              <IconButton
                label="Delete draft"
                icon={<Trash2 size={16} />}
                tone="danger"
                size="sm"
                onClick={() => removeDraft(draft.id)}
              />
            </li>
          ))}
        </ul>
      )}
    </div>
  );
};

export default DraftsDialog;
