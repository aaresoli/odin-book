import { Loader2 } from "lucide-react";
import { cn } from "../shared/lib/cn";

interface ActionButtonProps {
  loading?: boolean;
  idleText: string;
  loadingText?: string;
  className?: string;
  type?: "submit" | "button";
  onClick?: () => void;
  disabled?: boolean;
}

const ActionButton = ({
  loading = false,
  idleText,
  loadingText = "Loading...",
  className,
  type = "submit",
  onClick,
  disabled,
}: ActionButtonProps) => (
  <button
    type={type}
    onClick={onClick}
    className={cn(
      "flex w-full items-center justify-center rounded-full bg-x-white px-4 py-2 font-bold text-black transition duration-200",
      "hover:bg-x-white/80 disabled:cursor-not-allowed disabled:opacity-50",
      className,
    )}
    disabled={loading || disabled}
  >
    {loading ? (
      <>
        {loadingText}
        <Loader2 className="ml-2 h-4 w-4 animate-spin" />
      </>
    ) : (
      idleText
    )}
  </button>
);

export default ActionButton;
