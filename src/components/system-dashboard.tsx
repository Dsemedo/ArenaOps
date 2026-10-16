"use client";

import { useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Badge, Button, Input } from "./ui";
import { systemCreateVenueAction } from "@/lib/system-actions";
import {
  SUBSCRIPTION_ACCESS_LABEL,
  subscriptionAccessKind,
  subscriptionAccessTone,
  type SubscriptionFields,
} from "@/lib/subscription";

type VenueListItem = {
  id: string;
  name: string;
  slug: string;
  address: string | null;
  fieldsCount: number;
  membersCount: number;
  subscription: SubscriptionFields;
};

function listBadgeTone(
  kind: ReturnType<typeof subscriptionAccessKind>,
): "default" | "lime" | "muted" | "danger" | "warning" {
  const tone = subscriptionAccessTone(kind);
  if (tone === "ok") return "lime";
  if (tone === "warn") return "warning";
  if (tone === "danger") return "danger";
  return "muted";
}

export function SystemDashboard({ venues }: { venues: VenueListItem[] }) {
  const [showCreateVenue, setShowCreateVenue] = useState(false);

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-3">
        <p className="text-sm text-muted">
          {venues.length === 0
            ? "Nenhuma arena cadastrada ainda."
            : "Selecione uma arena para ver detalhes e gerenciar usuários."}
        </p>
        <Button
          type="button"
          variant={showCreateVenue ? "ghost" : "secondary"}
          onClick={() => setShowCreateVenue((v) => !v)}
        >
          {showCreateVenue ? "Cancelar" : "Nova arena"}
        </Button>
      </div>

      {showCreateVenue ? <CreateVenueCard /> : null}

      {venues.length > 0 ? (
        <ul className="divide-y divide-line overflow-hidden rounded-2xl border border-line bg-white/80">
          {venues.map((v) => {
            const access = subscriptionAccessKind(v.subscription);
            return (
              <li key={v.id}>
                <Link
                  href={`/sistema/arenas/${v.id}`}
                  className="group flex items-center gap-4 px-4 py-4 transition hover:bg-turf/5 sm:px-5"
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <p className="font-display text-lg font-bold text-ink group-hover:text-turf">
                        {v.name}
                      </p>
                      <Badge tone={listBadgeTone(access)}>
                        {SUBSCRIPTION_ACCESS_LABEL[access]}
                      </Badge>
                    </div>
                    <p className="mt-0.5 truncate text-sm text-muted">
                      /{v.slug}
                      {v.address ? ` · ${v.address}` : ""}
                    </p>
                    <p className="mt-1 text-xs text-muted">
                      {v.membersCount} usuário{v.membersCount === 1 ? "" : "s"}
                      {" · "}
                      {v.fieldsCount} campo{v.fieldsCount === 1 ? "" : "s"}
                    </p>
                  </div>
                  <span
                    className="shrink-0 text-muted transition group-hover:translate-x-0.5 group-hover:text-turf"
                    aria-hidden
                  >
                    →
                  </span>
                </Link>
              </li>
            );
          })}
        </ul>
      ) : !showCreateVenue ? (
        <div className="rounded-2xl border border-dashed border-line px-6 py-12 text-center">
          <p className="font-display text-lg font-bold text-ink">Comece pelo cadastro</p>
          <p className="mt-1 text-sm text-muted">
            Crie a primeira arena e vincule o dono para liberar o painel operacional.
          </p>
          <Button type="button" className="mt-5" onClick={() => setShowCreateVenue(true)}>
            Nova arena
          </Button>
        </div>
      ) : null}
    </div>
  );
}

function CreateVenueCard() {
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setError(null);
    const fd = new FormData(e.currentTarget);
    startTransition(async () => {
      const result = await systemCreateVenueAction(fd);
      if (!result.ok) setError(result.error);
      else router.push(`/sistema/arenas/${result.id}`);
    });
  }

  return (
    <form
      onSubmit={onSubmit}
      className="animate-fade-up space-y-3 rounded-2xl border border-line bg-white/80 p-4 sm:p-5"
    >
      <div>
        <p className="font-display text-base font-bold text-ink">Nova arena</p>
        <p className="text-sm text-muted">Cria a arena e o vínculo do dono.</p>
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        <Input label="Nome" name="name" required className="sm:col-span-2" />
        <Input
          label="Slug"
          name="slug"
          hint="Opcional — gera a partir do nome"
          className="sm:col-span-2"
        />
        <Input label="Dono — nome" name="ownerName" required />
        <Input label="Dono — e-mail" name="ownerEmail" type="email" required />
        <Input
          label="Dono — senha (obrigatória se e-mail novo)"
          name="ownerPassword"
          type="password"
          placeholder="Mínimo 6 caracteres"
          minLength={6}
          className="sm:col-span-2"
        />
      </div>
      {error && <p className="text-sm text-danger">{error}</p>}
      <Button type="submit" disabled={pending}>
        {pending ? "Criando…" : "Criar arena + dono"}
      </Button>
    </form>
  );
}
