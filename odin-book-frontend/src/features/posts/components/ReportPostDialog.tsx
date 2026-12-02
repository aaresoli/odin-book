import { useId, useState, type RefObject } from "react";
import { MAX_REPORT_REASON_LENGTH } from "@shared/schemas/common";
import { Modal } from "../../../components/ui/Modal";
import { Button } from "../../../components/ui/Button";
import { useReportPost } from "../hooks/usePostMutations";

const REASONS = [
  { id: "spam", label: "Spam", hint: "Misleading, repetitive or unwanted promotion" },
  { id: "abuse", label: "Harassment or hate", hint: "Targets someone or a group of people" },
  { id: "misinformation", label: "Misinformation", hint: "False or misleading claims" },
  { id: "other", label: "Something else", hint: "Tell us what's wrong" },
] as const;

type ReasonId = (typeof REASONS)[number]["id"];

interface ReportPostDialogProps {
  postId: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  returnFocusRef?: RefObject<HTMLElement | null>;
}

/** Report with an explicit reason (UX-16): nothing is sent on a single misclick. */
const ReportPostDialog = ({ postId, open, onOpenChange, returnFocusRef }: ReportPostDialogProps) => {
  const [reason, setReason] = useState<ReasonId | null>(null);
  const [details, setDetails] = useState("");
  const report = useReportPost();
  const groupId = useId();
  const detailsId = useId();

  const label = REASONS.find((item) => item.id === reason)?.label;
  const text = reason === "other" ? details.trim() : [label, details.trim()].filter(Boolean).join(": ");
  const valid = reason !== null && text.length >= 2 && text.length <= MAX_REPORT_REASON_LENGTH;

  return (
    <Modal
      open={open}
      onOpenChange={onOpenChange}
      title="Report post"
      description="Why are you reporting this post?"
      maxWidth="sm:max-w-md"
      returnFocusRef={returnFocusRef}
    >
      <form
        className="mt-4 flex flex-col gap-4"
        onSubmit={(event) => {
          event.preventDefault();
          if (!valid || report.isPending) return;
          report.mutate({ postId, reason: text }, { onSuccess: () => onOpenChange(false) });
        }}
      >
        <fieldset className="flex flex-col gap-1" aria-describedby={groupId}>
          <legend id={groupId} className="sr-only">
            Reason
          </legend>
          {REASONS.map((item) => (
            <label
              key={item.id}
              className="flex cursor-pointer items-start gap-3 rounded-xl px-3 py-2.5 hover:bg-surface-hover has-[:checked]:bg-surface"
            >
              <input
                type="radio"
                name="report-reason"
                value={item.id}
                checked={reason === item.id}
                onChange={() => setReason(item.id)}
                className="mt-1 h-4 w-4 accent-accent"
              />
              <span className="flex flex-col">
                <span className="font-semibold text-fg">{item.label}</span>
                <span className="text-sm text-muted">{item.hint}</span>
              </span>
            </label>
          ))}
        </fieldset>
        {reason && (
          <div className="flex flex-col gap-1">
            <label htmlFor={detailsId} className="text-sm font-semibold text-fg">
              {reason === "other" ? "What's wrong?" : "Anything else? (optional)"}
            </label>
            <textarea
              id={detailsId}
              value={details}
              onChange={(event) => setDetails(event.target.value)}
              rows={3}
              maxLength={MAX_REPORT_REASON_LENGTH - 40}
              className="field resize-none"
            />
          </div>
        )}
        <Button type="submit" size="lg" block disabled={!valid} loading={report.isPending} loadingText="Sending">
          Report
        </Button>
      </form>
    </Modal>
  );
};

export default ReportPostDialog;
