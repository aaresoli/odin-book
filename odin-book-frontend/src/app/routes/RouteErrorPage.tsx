import { isRouteErrorResponse, useNavigate, useRouteError } from "react-router-dom";

function RouteErrorPage() {
  const error = useRouteError();
  const navigate = useNavigate();

  const message = (() => {
    if (isRouteErrorResponse(error)) {
      if (error.status === 404) return "This page doesn't exist.";
      if (error.status === 401) return "You aren't authorized to see this.";
      if (error.status === 503) return "Looks like our API is down.";
      return error.statusText || "Something went wrong.";
    }
    if (error instanceof Error) return error.message;
    return "Something went wrong.";
  })();

  const detail =
    error instanceof Error
      ? error.stack
      : isRouteErrorResponse(error) && error.data
        ? JSON.stringify(error.data, null, 2)
        : null;

  return (
    <div className="flex min-h-screen flex-col items-center justify-center gap-4 bg-black p-6 text-center text-white">
      <h1 className="text-2xl font-semibold">{message}</h1>
      <p className="text-sm text-gray-secondary">
        Try refreshing or head back to the timeline.
      </p>
      {detail && (
        <pre className="max-h-48 max-w-lg overflow-auto rounded-lg border border-white/10 bg-zinc-900 p-3 text-left text-xs text-red-300">
          {detail}
        </pre>
      )}
      <button
        type="button"
        onClick={() => navigate("/home")}
        className="rounded-full bg-white px-6 py-2 font-semibold text-black hover:bg-white/90"
      >
        Go home
      </button>
    </div>
  );
}

export default RouteErrorPage;
