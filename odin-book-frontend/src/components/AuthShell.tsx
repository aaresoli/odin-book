import type { ReactNode } from "react";
import { LogoMark, Wordmark } from "./ui/Logo";

interface AuthShellProps {
  title: string;
  subtitle?: string;
  children: ReactNode;
  footer?: ReactNode;
}

const AuthShell = ({ title, subtitle, children, footer }: AuthShellProps) => (
  <div className="flex min-h-[100dvh] flex-col bg-black text-fg lg:flex-row">
    <section
      aria-label="About Odin Book"
      className="relative hidden flex-1 overflow-hidden border-r border-border lg:flex lg:flex-col lg:justify-between lg:p-14"
    >
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -left-40 -top-40 h-[720px] w-[720px] rounded-full bg-[radial-gradient(circle,rgb(var(--color-accent)/0.22),transparent_65%)]"
      />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -bottom-24 -right-24 opacity-[0.07]"
      >
        <LogoMark size={520} />
      </div>
      <Wordmark className="relative" markSize={40} textClassName="text-[26px]" />
      <div className="relative max-w-md">
        <p className="text-[44px] font-extrabold leading-[1.05] tracking-[-0.035em] text-fg">
          Thought and memory, out loud.
        </p>
        <p className="mt-5 text-[17px] leading-relaxed text-muted">
          Post, reply, quote and message. Likes, replies and DMs arrive the
          moment they happen.
        </p>
      </div>
      <p className="relative text-sm text-muted">A full-stack TypeScript portfolio project.</p>
    </section>

    <main className="flex flex-1 items-center justify-center px-6 py-12 pb-[calc(3rem+var(--safe-bottom))] pt-[calc(3rem+var(--safe-top))]">
      <div className="w-full max-w-[400px]">
        <Wordmark className="mb-10 lg:hidden" markSize={36} />
        <h1 className="text-[31px] font-extrabold leading-tight tracking-[-0.03em] text-fg">{title}</h1>
        {subtitle && <p className="mt-2 text-[15px] text-muted">{subtitle}</p>}
        <div className="mt-8">{children}</div>
        {footer && <div className="mt-8 text-[15px] text-muted">{footer}</div>}
      </div>
    </main>
  </div>
);

export default AuthShell;
