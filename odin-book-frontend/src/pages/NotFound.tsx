import { Link } from "react-router-dom";
import useTitle from "../hooks/useTitle";
import { LogoMark } from "../components/ui/Logo";
import { buttonClasses } from "../components/ui/buttonClasses";

export default function NotFound() {
  useTitle("Page not found");
  return (
    <main className="flex min-h-[100dvh] flex-col items-center justify-center bg-black px-6 text-center text-fg">
      <LogoMark size={56} title="Odin Book" />
      <p className="mt-10 text-sm font-semibold tabular-nums text-accent">404</p>
      <h1 className="mt-2 text-[31px] font-extrabold leading-tight tracking-[-0.03em]">
        This page doesn&apos;t exist
      </h1>
      <p className="mt-3 max-w-sm text-[15px] text-muted">
        The link may be broken or the page may have been removed. Try searching
        for what you were after.
      </p>
      <div className="mt-8 flex flex-col gap-3 sm:flex-row">
        <Link to="/home" className={buttonClasses({ size: "lg" })}>
          Go to Home
        </Link>
        <Link to="/explore" className={buttonClasses({ variant: "secondary", size: "lg" })}>
          Search Odin Book
        </Link>
      </div>
    </main>
  );
}
