import { Link } from "@tanstack/react-router";
import type { ReactNode } from "react";

export function AuthLayout({ title, subtitle, children }: { title: string; subtitle?: ReactNode; children: ReactNode }) {
  return (
    <main className="grid min-h-dvh place-items-center pad-screen">
      <div className="flex w-full max-w-sm flex-col gap-6">
        <Link to="/" className="font-display text-22 text-accent-text">
          Lumio
        </Link>
        <div className="flex flex-col gap-2">
          <h1 className="text-40 leading-tight">{title}</h1>
          {subtitle ? <p className="text-16 text-muted">{subtitle}</p> : null}
        </div>
        {children}
      </div>
    </main>
  );
}

export function FormError({ message }: { message: string | null }) {
  if (!message) {
    return null;
  }
  return (
    <p role="alert" className="rounded-control border border-danger px-4 py-3 text-14 text-text">
      {message}
    </p>
  );
}
