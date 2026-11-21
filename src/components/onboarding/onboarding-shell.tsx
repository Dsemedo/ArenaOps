"use client";

import type { ReactNode } from "react";
import { BrandLogo } from "../brand-logo";
import { Button } from "../ui";

export function OnboardingShell({
  title,
  subtitle,
  step,
  total,
  children,
  footer,
}: {
  title: string;
  subtitle?: string;
  step: number;
  total: number;
  children: ReactNode;
  footer: ReactNode;
}) {
  const progress = Math.max(0, Math.min(100, Math.round((step / total) * 100)));

  return (
    <div className="fixed inset-0 z-[80] overflow-y-auto bg-areia">
      <div className="mx-auto flex min-h-dvh w-full max-w-lg flex-col px-4 py-6 sm:px-6">
        <header className="mb-6">
          <BrandLogo className="text-grama" textClassName="text-lg text-tinta" />
          <div className="mt-5">
            <p className="text-xs font-semibold uppercase tracking-wide text-muted">
              Passo {step} de {total}
            </p>
            <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-white">
              <div className="h-full rounded-full bg-turf transition-all" style={{ width: `${progress}%` }} />
            </div>
          </div>
          <h1 className="mt-4 font-display text-2xl font-bold text-ink sm:text-3xl">{title}</h1>
          {subtitle ? <p className="mt-2 text-sm text-muted">{subtitle}</p> : null}
        </header>

        <div className="flex-1 space-y-4">{children}</div>

        <footer className="mt-8 flex flex-col gap-2 border-t border-line pt-4 sm:flex-row sm:justify-end">
          {footer}
        </footer>
      </div>
    </div>
  );
}

export function OnboardingCard({ title, children }: { title?: string; children: ReactNode }) {
  return (
    <section className="rounded-2xl border border-line bg-white/80 p-4 sm:p-5">
      {title ? <h2 className="font-display text-base font-bold text-ink">{title}</h2> : null}
      <div className={title ? "mt-2 space-y-2 text-sm text-muted" : "space-y-2 text-sm text-muted"}>
        {children}
      </div>
    </section>
  );
}

export function OnboardingNav({
  onBack,
  onNext,
  nextLabel = "Continuar",
  backLabel = "Voltar",
  nextDisabled,
  pending,
  showBack = true,
}: {
  onBack?: () => void;
  onNext: () => void;
  nextLabel?: string;
  backLabel?: string;
  nextDisabled?: boolean;
  pending?: boolean;
  showBack?: boolean;
}) {
  return (
    <>
      {showBack && onBack ? (
        <Button type="button" variant="secondary" onClick={onBack} disabled={pending} className="sm:order-1">
          {backLabel}
        </Button>
      ) : null}
      <Button type="button" onClick={onNext} disabled={nextDisabled || pending} className="sm:order-2">
        {pending ? "Salvando…" : nextLabel}
      </Button>
    </>
  );
}
