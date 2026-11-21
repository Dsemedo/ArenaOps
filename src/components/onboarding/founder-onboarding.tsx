"use client";

import { useEffect, useMemo, useState, useTransition } from "react";
import Link from "next/link";
import { Button, Input } from "../ui";
import { WhatsAppIcon } from "../whatsapp-icon";
import { completeFounderOnboardingAction } from "@/lib/onboarding-actions";
import { founderChecklist, ownerAccessMessage } from "@/lib/onboarding";
import { whatsappHref } from "@/lib/whatsapp";

export type FounderOnboardingVenue = {
  id: string;
  name: string;
  slug: string;
  fieldsCount: number;
  founderOnboardingCompletedAt: string | null;
  owner: { name: string; email: string } | null;
};

function storageKey(venueId: string) {
  return `founder-onboarding:${venueId}`;
}

type LocalFlags = { accessSent: boolean; panelChecked: boolean };

function readFlags(venueId: string): LocalFlags {
  try {
    const raw = window.localStorage.getItem(storageKey(venueId));
    if (!raw) return { accessSent: false, panelChecked: false };
    const parsed = JSON.parse(raw) as Partial<LocalFlags>;
    return {
      accessSent: Boolean(parsed.accessSent),
      panelChecked: Boolean(parsed.panelChecked),
    };
  } catch {
    return { accessSent: false, panelChecked: false };
  }
}

function writeFlags(venueId: string, flags: LocalFlags) {
  try {
    window.localStorage.setItem(storageKey(venueId), JSON.stringify(flags));
  } catch {
    /* ignore */
  }
}

export function FounderOnboardingPanel({ venue }: { venue: FounderOnboardingVenue }) {
  const completed = Boolean(venue.founderOnboardingCompletedAt);
  const [flags, setFlags] = useState<LocalFlags>({ accessSent: false, panelChecked: false });
  const [ready, setReady] = useState(false);
  const [ownerPhone, setOwnerPhone] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    setFlags(readFlags(venue.id));
    setReady(true);
  }, [venue.id]);

  function setFlag(patch: Partial<LocalFlags>) {
    setFlags((prev) => {
      const next = { ...prev, ...patch };
      writeFlags(venue.id, next);
      return next;
    });
  }

  const steps = useMemo(
    () =>
      founderChecklist({
        hasOwner: Boolean(venue.owner),
        fieldsCount: venue.fieldsCount,
        accessSent: flags.accessSent,
        panelChecked: flags.panelChecked,
        completed,
      }),
    [venue.owner, venue.fieldsCount, flags, completed],
  );

  const doneCount = steps.filter((s) => s.done).length;
  const message = venue.owner
    ? ownerAccessMessage({
        ownerName: venue.owner.name,
        venueName: venue.name,
        email: venue.owner.email,
      })
    : "";

  const wa = ownerPhone.trim() ? whatsappHref(ownerPhone, message) : null;

  async function copyMessage() {
    if (!message) return;
    try {
      await navigator.clipboard.writeText(message);
      setCopied(true);
      setFlag({ accessSent: true });
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      setCopied(false);
    }
  }

  function finish(nextCompleted: boolean) {
    setError(null);
    startTransition(async () => {
      const result = await completeFounderOnboardingAction(venue.id, nextCompleted);
      if (!result.ok) setError(result.error);
    });
  }

  if (!ready) return null;

  if (completed) {
    return (
      <section className="rounded-2xl border border-grama/30 bg-lime-soft/40 p-4 sm:p-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="font-display text-lg font-bold text-ink">Onboarding do fundador</h2>
            <p className="mt-1 text-sm text-muted">Handoff desta arena marcado como concluído.</p>
          </div>
          <Button type="button" variant="ghost" disabled={pending} onClick={() => finish(false)}>
            Reabrir checklist
          </Button>
        </div>
      </section>
    );
  }

  return (
    <section className="space-y-4 rounded-2xl border border-turf/30 bg-lime-soft/35 p-4 sm:p-5">
      <div>
        <h2 className="font-display text-xl font-bold text-ink">Onboarding — nova arena</h2>
        <p className="mt-1 text-sm text-muted">
          Checklist pra você depois que o negócio fecha. {doneCount} de {steps.length} passos.
        </p>
        <div className="mt-3 h-1.5 w-full max-w-xs overflow-hidden rounded-full bg-white">
          <div
            className="h-full rounded-full bg-turf transition-all"
            style={{ width: `${(doneCount / steps.length) * 100}%` }}
          />
        </div>
      </div>

      <ul className="space-y-2">
        {steps.map((step) => (
          <li key={step.id} className="flex items-start gap-2.5 text-sm">
            <span
              aria-hidden
              className={`mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-[11px] ${
                step.done ? "bg-turf text-on-turf" : "border-2 border-turf/35 bg-white"
              }`}
            >
              {step.done ? "✓" : ""}
            </span>
            <span className="min-w-0 flex-1">
              <span className={`font-semibold ${step.done ? "text-muted line-through" : "text-ink"}`}>
                {step.label}
              </span>
              {step.hint ? <span className="mt-0.5 block text-xs text-muted">{step.hint}</span> : null}
            </span>
          </li>
        ))}
      </ul>

      <div className="space-y-3 rounded-xl border border-line bg-white/80 p-3 sm:p-4">
        <p className="text-sm font-semibold text-ink">Enviar acesso ao dono</p>
        {!venue.owner ? (
          <p className="text-sm text-muted">Vincule o dono abaixo para gerar a mensagem.</p>
        ) : (
          <>
            <Input
              label="WhatsApp do dono"
              value={ownerPhone}
              onChange={(e) => setOwnerPhone(e.target.value)}
              placeholder="DDD + número"
              hint="Só pra abrir o WhatsApp com a mensagem pronta — não fica salvo."
            />
            <pre className="max-h-40 overflow-auto whitespace-pre-wrap rounded-xl bg-sand px-3 py-2 text-xs text-ink">
              {message}
            </pre>
            <div className="flex flex-wrap gap-2">
              {wa ? (
                <a
                  href={wa}
                  target="_blank"
                  rel="noopener noreferrer"
                  onClick={() => setFlag({ accessSent: true })}
                  className="inline-flex items-center gap-2 rounded-xl bg-turf px-4 py-2.5 text-sm font-semibold text-on-turf transition hover:bg-turf-deep"
                >
                  <WhatsAppIcon className="h-4 w-4" />
                  Abrir WhatsApp
                </a>
              ) : (
                <Button type="button" disabled>
                  Abrir WhatsApp
                </Button>
              )}
              <Button type="button" variant="secondary" onClick={copyMessage}>
                {copied ? "Mensagem copiada" : "Copiar mensagem"}
              </Button>
              {!flags.accessSent ? (
                <Button type="button" variant="ghost" onClick={() => setFlag({ accessSent: true })}>
                  Já enviei
                </Button>
              ) : null}
            </div>
          </>
        )}
      </div>

      <div className="flex flex-wrap gap-2">
        <Link
          href={`/a/${venue.slug}/admin`}
          onClick={() => setFlag({ panelChecked: true })}
          className="inline-flex items-center rounded-xl bg-white px-4 py-2.5 text-sm font-semibold text-ink ring-1 ring-line transition hover:bg-lime-soft/60"
        >
          Abrir painel e conferir
        </Link>
        {!flags.panelChecked ? (
          <Button type="button" variant="ghost" onClick={() => setFlag({ panelChecked: true })}>
            Já conferi o painel
          </Button>
        ) : null}
      </div>

      {error && (
        <p className="rounded-lg bg-danger/10 px-3 py-2 text-sm text-danger" role="alert">
          {error}
        </p>
      )}

      <Button
        type="button"
        disabled={pending || !venue.owner || venue.fieldsCount < 1}
        onClick={() => finish(true)}
      >
        {pending ? "Salvando…" : "Concluir onboarding do fundador"}
      </Button>
    </section>
  );
}
