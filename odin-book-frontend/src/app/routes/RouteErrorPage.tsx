import { isRouteErrorResponse, useNavigate } from "react-router-dom";
import { LogoMark } from "../../components/ui/Logo";
import { Button } from "../../components/ui/Button";

/** Shown by `RouteErrorBoundary` when a page fails to render or its code fails to load. */
function RouteErrorPage({ error }: { error: unknown }) {
  const navigate = useNavigate();

  const message = (() => {
    if (isRouteErrorResponse(error)) {
      if (error.status === 404) return "This page doesn't exist.";
      if (error.status === 401) return "You aren't authorized to see this.";
      if (error.status === 503) return "Odin Book is temporarily unavailable.";
      return error.statusText || "Something went wrong.";
    }
    return "Something went wrong.";
  })();

  // Stack traces are useful locally but are noise (and a leak) in production.
  const detail = import.meta.env.DEV
    ? error instanceof Error
      ? error.stack
      : isRouteErrorResponse(error) && error.data
        ? JSON.stringify(error.data, null, 2)
        : null
    : null;

  return (
    <main
      role="alert"
      className="flex min-h-[100dvh] flex-col items-center justify-center gap-4 bg-black p-6 text-center text-fg"
    >
      <LogoMark size={48} />
      <h1 className="mt-4 text-2xl font-extrabold tracking-tight">{message}</h1>
      <p className="max-w-sm text-[15px] text-muted">Reload the page, or go back to your timeline.</p>
      {detail && (
        <pre className="max-h-48 max-w-lg overflow-auto rounded-lg border border-border bg-surface p-3 text-left text-xs text-red-300">
          {detail}
        </pre>
      )}
      <div className="mt-2 flex gap-3">
        <Button variant="secondary" onClick={() => window.location.reload()}>
          Reload
        </Button>
        <Button onClick={() => void navigate("/home")}>Go to Home</Button>
      </div>
    </main>
  );
}

export default RouteErrorPage;
