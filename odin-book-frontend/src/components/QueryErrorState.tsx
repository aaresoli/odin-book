import { AlertCircle, RotateCcw } from "lucide-react";

interface QueryErrorStateProps {
  message?: string;
  onRetry?: () => void;
  title?: string;
}

const QueryErrorState = ({
  message = "Please check your connection and try again.",
  onRetry,
  title = "Something went wrong",
}: QueryErrorStateProps) => (
  <div
    role="alert"
    className="mx-auto flex max-w-sm flex-col items-center px-6 py-16 text-center"
  >
    <span className="mb-4 rounded-full bg-red-500/10 p-3 text-red-400">
      <AlertCircle aria-hidden="true" size={24} />
    </span>
    <h2 className="text-lg font-bold text-white">{title}</h2>
    <p className="mt-2 text-sm leading-6 text-gray-secondary">{message}</p>
    {onRetry && (
      <button
        type="button"
        className="x-btn-secondary mt-5"
        onClick={onRetry}
      >
        <RotateCcw aria-hidden="true" size={15} />
        Try again
      </button>
    )}
  </div>
);

export default QueryErrorState;
