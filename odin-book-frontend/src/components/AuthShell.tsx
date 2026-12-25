import type { ReactNode } from "react";

interface AuthShellProps {
  title: string;
  subtitle?: string;
  children: ReactNode;
  footer?: ReactNode;
}

const AuthShell = ({ title, subtitle, children, footer }: AuthShellProps) => (
  <main className="flex min-h-screen flex-col bg-[#080b10] text-white md:flex-row">
    <section className="auth-atmosphere relative hidden min-h-screen flex-1 items-center justify-center overflow-hidden border-r border-white/10 md:flex">
      <div className="auth-orbit auth-orbit-one" aria-hidden="true" />
      <div className="auth-orbit auth-orbit-two" aria-hidden="true" />
      <div className="relative z-10 max-w-xl px-12 py-16 lg:px-20">
        <div className="mb-24 flex items-center gap-3">
          <img src="/logo.svg" alt="" className="h-11 w-auto" />
          <span className="text-sm font-bold tracking-[0.26em] text-white/75">ODIN BOOK</span>
        </div>
        <p className="mb-5 text-xs font-semibold uppercase tracking-[0.3em] text-sky-300">
          A space to think out loud
        </p>
        <p className="max-w-lg font-serif text-5xl leading-[1.12] tracking-tight text-[#f4f2eb] lg:text-6xl">
          Good ideas deserve a conversation.
        </p>
        <p className="mt-7 max-w-sm text-base leading-7 text-slate-300">
          Share what you are making, find curious people, and keep the thoughts worth returning to.
        </p>
        <div className="mt-20 h-px max-w-sm bg-gradient-to-r from-sky-400/70 to-transparent" />
        <p className="mt-5 text-xs uppercase tracking-[0.22em] text-slate-400">
          Write &nbsp;·&nbsp; Connect &nbsp;·&nbsp; Discover
        </p>
      </div>
    </section>
    <section className="flex min-h-screen flex-1 items-center justify-center px-6 py-12 sm:px-10">
      <div className="w-full max-w-md space-y-7">
        <div className="flex flex-col items-center text-center md:items-start md:text-left">
          <img src="/logo.svg" alt="Odin Book" className="mb-7 h-12 w-auto md:hidden" />
          <h1 className="font-serif text-4xl leading-tight tracking-tight sm:text-5xl">{title}</h1>
          {subtitle && (
            <p className="mt-3 text-sm leading-6 text-slate-400">{subtitle}</p>
          )}
        </div>
        {children}
        {footer && <div className="border-t border-white/10 pt-6 text-center text-sm text-slate-400 md:text-left">{footer}</div>}
      </div>
    </section>
  </main>
);

export default AuthShell;
