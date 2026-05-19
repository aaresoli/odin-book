import type { ReactNode } from "react";

interface AuthShellProps {
  title: string;
  subtitle?: string;
  children: ReactNode;
  footer?: ReactNode;
}

const AuthShell = ({ title, subtitle, children, footer }: AuthShellProps) => (
  <main className="flex min-h-screen flex-col bg-black text-white sm:flex-row">
    <section className="relative hidden flex-1 items-center justify-center overflow-hidden bg-gradient-to-br from-black via-zinc-950 to-zinc-900 sm:flex">
      <div className="absolute inset-0 opacity-50 mix-blend-screen">
        <div className="absolute -left-32 top-10 h-72 w-72 rounded-full bg-btn-blue/40 blur-3xl" />
        <div className="absolute right-0 top-1/2 h-80 w-80 rounded-full bg-purple-600/30 blur-3xl" />
        <div className="absolute bottom-10 left-1/3 h-64 w-64 rounded-full bg-pink-500/30 blur-3xl" />
      </div>
      <div className="relative max-w-sm px-12 text-white/90">
        <img src="/logo.svg" alt="" className="mb-6 h-12 w-auto opacity-90" />
        <p className="text-3xl font-semibold leading-tight">
          The conversation is what makes it worth showing up.
        </p>
        <p className="mt-4 text-sm text-white/60">
          Real-time posts, replies, bookmarks, and DMs — built end-to-end in
          TypeScript and ready for prime time.
        </p>
      </div>
    </section>
    <section className="flex flex-1 items-center justify-center px-6 py-12">
      <div className="w-full max-w-md space-y-6">
        <div className="flex flex-col items-center text-center sm:items-start sm:text-left">
          <img src="/logo.svg" alt="Odin Book" className="mb-4 h-10 w-auto sm:hidden" />
          <h1 className="text-3xl font-bold sm:text-4xl">{title}</h1>
          {subtitle && (
            <p className="mt-2 text-sm text-gray-secondary">{subtitle}</p>
          )}
        </div>
        {children}
        {footer && <div className="text-center text-sm text-gray-secondary">{footer}</div>}
      </div>
    </section>
  </main>
);

export default AuthShell;
