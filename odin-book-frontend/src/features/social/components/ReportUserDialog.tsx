import { useId, useState, type FormEvent } from "react";
import { MAX_REPORT_REASON_LENGTH } from "@shared/schemas/common";
import { Modal } from "../../../components/ui/Modal";
import { Button } from "../../../components/ui/Button";
import { useReportUserMutation } from "../hooks/useSafetyMutation";

const REASONS = [
  { id: "spam", label: "Spam", hint: "Fake engagement, scams or repetitive posts" },
  { id: "harassment", label: "Harassment or bullying", hint: "Targeting, insulting or threatening someone" },
  { id: "impersonation", label: "Impersonation", hint: "Pretending to be someone else" },
  { id: "hate", label: "Hateful content", hint: "Attacks on people based on who they are" },
  { id: "other", label: "Something else", hint: "Tell us what's wrong" },
] as const;

type ReasonId = (typeof REASONS)[number]["id"];

interface ReportUserDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  user: { id: string; handler: string };
  returnFocusRef?: React.RefObject<HTMLElement | null>;
}

/** Asks why before reporting an account (UX-16): one reason plus optional details. */
const ReportUserDialog = ({ open, onOpenChange, user, returnFocusRef }: ReportUserDialogProps) => {
  const [reason, setReason] = useState<ReasonId | null>(null);
  const [details, setDetails] = useState("");
  const [error, setError] = useState<string | null>(null);
  const mutation = useReportUserMutation();
  const baseId = useId();

  const reset = () => {
    setReason(null);
    setDetails("");
    setError(null);
  };

  const onSubmit = (event: FormEvent) => {
    event.preventDefault();
    if (!reason) {
      setError("Choose a reason.");
      return;
    }
    const label = REASONS.find((r) => r.id === reason)?.label ?? "Other";
    const text = details.trim() ? `${label}: ${details.trim()}` : label;
    mutation.mutate(
      { userId: user.id, handler: user.handler, reason: text.slice(0, MAX_REPORT_REASON_LENGTH) },
      {
        onSuccess: () => {
          reset();
          onOpenChange(false);
        },
      },
    );
  };

  const detailsMax = MAX_REPORT_REASON_LENGTH - 40;

  return (
    <Modal
      open={open}
      onOpenChange={(next) => {
        if (!next) reset();
        onOpenChange(next);
      }}
      title={`Report @${user.handler}`}
      description="Reports are private. The account won't know who reported it."
      mobile="sheet"
      maxWidth="sm:max-w-md"
      returnFocusRef={returnFocusRef}
    >
      <form onSubmit={onSubmit} noValidate className="mt-4">
        <fieldset aria-describedby={error ? `${baseId}-error` : undefined}>
          <legend className="mb-2 text-[15px] font-semibold text-fg">What&apos;s going on?</legend>
          <div className="space-y-1">
            {REASONS.map((r) => (
              <label
                key={r.id}
                className="flex cursor-pointer items-start gap-3 rounded-xl px-3 py-2.5 hover:bg-surface has-[:checked]:bg-surface"
              >
                <input
                  type="radio"
                  name={`${baseId}-reason`}
                  value={r.id}
                  checked={reason === r.id}
                  onChange={() => {
                    setReason(r.id);
                    setError(null);
                  }}
                  className="mt-1 h-4 w-4 accent-accent"
                />
                <span className="flex flex-col">
                  <span className="text-[15px] text-fg">{r.label}</span>
                  <span className="text-sm text-muted">{r.hint}</span>
                </span>
              </label>
            ))}
          </div>
        </fieldset>
        {error && (
          <p id={`${baseId}-error`} role="alert" className="mt-2 text-sm text-red-400">
            {error}
          </p>
        )}
        <label htmlFor={`${baseId}-details`} className="mt-4 block text-sm font-medium text-fg">
          Details <span className="font-normal text-muted">(optional)</span>
        </label>
        <textarea
          id={`${baseId}-details`}
          value={details}
          maxLength={detailsMax}
          onChange={(event) => setDetails(event.target.value)}
          rows={3}
          className="field mt-1.5 w-full resize-none"
        />
        <Button type="submit" size="lg" block className="mt-5" loading={mutation.isPending} loadingText="Sending">
          Send report
        </Button>
      </form>
    </Modal>
  );
};

export default ReportUserDialog;
