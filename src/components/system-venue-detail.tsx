"use client";

import { useEffect, useState, useTransition } from "react";
import Link from "next/link";
import { Badge, Button, Input, Select } from "./ui";
import {
  systemLinkMemberAction,
  systemRemoveMemberAction,
  systemSetVenueModuleAction,
  systemUpdateMemberRoleAction,
  systemUpdateVenueSubscriptionAction,
} from "@/lib/system-actions";
import type { VenueModuleId } from "@/lib/modules";
import { VENUE_ROLES } from "@/lib/roles";
import {
  SUBSCRIPTION_ACCESS_LABEL,
  SUBSCRIPTION_GRACE_DAYS,
  SUBSCRIPTION_PLAN_LABEL,
  SUBSCRIPTION_PLANS,
  SUBSCRIPTION_STATUS_LABEL,
  SUBSCRIPTION_STATUSES,
  subscriptionAccessKind,
  subscriptionAccessTone,
  type SubscriptionFields,
} from "@/lib/subscription";
import { formatShortDate } from "@/lib/time";

type MemberDTO = {
  id: string;
  role: string;
  roleLabel: string;
  user: { id: string; name: string; email: string };
};

export type SystemVenueModuleDTO = {
  id: VenueModuleId;
  label: string;
  description: string;
  enabled: boolean;
};

export type SystemVenueDetailDTO = {
  id: string;
  name: string;
  slug: string;
  phone: string | null;
  address: string | null;
  openHour: number;
  closeHour: number;
  fieldsCount: number;
  members: MemberDTO[];
  modules: SystemVenueModuleDTO[];
  subscription: SubscriptionFields;
};

function accessBadgeTone(
  kind: ReturnType<typeof subscriptionAccessKind>,
): "default" | "lime" | "muted" | "danger" | "warning" {
  const tone = subscriptionAccessTone(kind);
  if (tone === "ok") return "lime";
  if (tone === "warn") return "warning";
  if (tone === "danger") return "danger";
  return "muted";
}

export function SystemVenueDetail({ venue }: { venue: SystemVenueDetailDTO }) {
  const [error, setError] = useState<string | null>(null);
  const [moduleError, setModuleError] = useState<string | null>(null);
  const [subError, setSubError] = useState<string | null>(null);
  const [subSaved, setSubSaved] = useState(false);
  const [pending, startTransition] = useTransition();
  const [modules, setModules] = useState(venue.modules);
  const [subscription, setSubscription] = useState(venue.subscription);

  useEffect(() => {
    setModules(venue.modules);
  }, [venue.modules]);

  useEffect(() => {
    setSubscription(venue.subscription);
  }, [venue.subscription]);

  const accessKind = subscriptionAccessKind(subscription);

  function linkMember(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setError(null);
    const fd = new FormData(e.currentTarget);
    fd.set("venueId", venue.id);
    startTransition(async () => {
      const result = await systemLinkMemberAction(fd);
      if (!result.ok) setError(result.error);
      else (e.target as HTMLFormElement).reset();
    });
  }

  function changeRole(memberId: string, role: string) {
    startTransition(async () => {
      await systemUpdateMemberRoleAction(memberId, role);
    });
  }

  function remove(memberId: string) {
    if (!confirm("Remover vínculo deste usuário com a arena?")) return;
    startTransition(async () => {
      await systemRemoveMemberAction(memberId);
    });
  }

  function toggleModule(moduleId: VenueModuleId, enabled: boolean) {
    setModuleError(null);
    const previous = modules;
    setModules((list) => list.map((m) => (m.id === moduleId ? { ...m, enabled } : m)));
    startTransition(async () => {
      const result = await systemSetVenueModuleAction(venue.id, moduleId, enabled);
      if (!result.ok) {
        setModules(previous);
        setModuleError(result.error);
      }
    });
  }

  function saveSubscription(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setSubError(null);
    setSubSaved(false);
    const fd = new FormData(e.currentTarget);
    fd.set("venueId", venue.id);
    const next: SubscriptionFields = {
      subscriptionPlan: String(fd.get("subscriptionPlan") || "") || null,
      subscriptionStatus: String(fd.get("subscriptionStatus") || "") || null,
      currentPeriodEnd: String(fd.get("currentPeriodEnd") || "") || null,
    };
    startTransition(async () => {
      const result = await systemUpdateVenueSubscriptionAction(fd);
      if (!result.ok) {
        setSubError(result.error);
        return;
      }
      setSubscription(next);
      setSubSaved(true);
    });
  }

  return (
    <div className="space-y-8">
      <section className="space-y-3">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h1 className="font-display text-3xl font-bold text-ink">{venue.name}</h1>
            <p className="mt-1 text-sm text-muted">/{venue.slug}</p>
          </div>
          <Link
            href={`/a/${venue.slug}/admin`}
            className="inline-flex items-center rounded-xl bg-turf px-4 py-2.5 text-sm font-semibold text-on-turf transition hover:bg-turf-deep"
          >
            Abrir painel →
          </Link>
        </div>

        <dl className="grid gap-3 text-sm sm:grid-cols-2">
          <div>
            <dt className="text-xs font-semibold uppercase tracking-wide text-muted">Horário</dt>
            <dd className="mt-0.5 text-ink">
              {venue.openHour}:00–{venue.closeHour}:00
            </dd>
          </div>
          <div>
            <dt className="text-xs font-semibold uppercase tracking-wide text-muted">Campos</dt>
            <dd className="mt-0.5 text-ink">
              {venue.fieldsCount} campo{venue.fieldsCount === 1 ? "" : "s"}
            </dd>
          </div>
          {venue.phone ? (
            <div>
              <dt className="text-xs font-semibold uppercase tracking-wide text-muted">Telefone</dt>
              <dd className="mt-0.5 text-ink">{venue.phone}</dd>
            </div>
          ) : null}
          {venue.address ? (
            <div className="sm:col-span-2">
              <dt className="text-xs font-semibold uppercase tracking-wide text-muted">Endereço</dt>
              <dd className="mt-0.5 text-ink">{venue.address}</dd>
            </div>
          ) : null}
        </dl>
      </section>

      <section className="space-y-3 border-t border-line pt-6">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div>
            <h2 className="font-display text-xl font-bold text-ink">Assinatura</h2>
            <p className="text-sm text-muted">
              Só você vê isso. Cobrança e bloqueio ainda não estão ativos.
            </p>
          </div>
          <Badge tone={accessBadgeTone(accessKind)}>
            {SUBSCRIPTION_ACCESS_LABEL[accessKind]}
          </Badge>
        </div>

        <form
          onSubmit={saveSubscription}
          className="space-y-3 rounded-2xl border border-line bg-white/80 p-4 sm:p-5"
        >
          <div className="grid gap-3 sm:grid-cols-3">
            <Select
              label="Plano"
              name="subscriptionPlan"
              defaultValue={subscription.subscriptionPlan ?? "mensal"}
              key={`plan-${subscription.subscriptionPlan ?? "mensal"}`}
            >
              {SUBSCRIPTION_PLANS.map((p) => (
                <option key={p} value={p}>
                  {SUBSCRIPTION_PLAN_LABEL[p]}
                </option>
              ))}
            </Select>
            <Select
              label="Status"
              name="subscriptionStatus"
              defaultValue={subscription.subscriptionStatus ?? "trial"}
              key={`status-${subscription.subscriptionStatus ?? "trial"}`}
            >
              {SUBSCRIPTION_STATUSES.map((s) => (
                <option key={s} value={s}>
                  {SUBSCRIPTION_STATUS_LABEL[s]}
                </option>
              ))}
            </Select>
            <Input
              label="Válido até"
              name="currentPeriodEnd"
              type="date"
              required
              defaultValue={subscription.currentPeriodEnd ?? ""}
              key={`end-${subscription.currentPeriodEnd ?? ""}`}
            />
          </div>
          <p className="text-xs text-muted">
            Carência de {SUBSCRIPTION_GRACE_DAYS} dias após o vencimento (quando o bloqueio do painel
            existir).
            {subscription.currentPeriodEnd
              ? ` Hoje o período termina em ${formatShortDate(subscription.currentPeriodEnd)}.`
              : ""}
          </p>
          {subError ? (
            <p className="text-sm text-danger" role="alert">
              {subError}
            </p>
          ) : null}
          {subSaved && !subError ? (
            <p className="text-sm text-turf" role="status">
              Assinatura salva.
            </p>
          ) : null}
          <Button type="submit" disabled={pending} variant="secondary">
            {pending ? "Salvando…" : "Salvar assinatura"}
          </Button>
        </form>
      </section>

      <section className="space-y-3 border-t border-line pt-6">
        <div>
          <h2 className="font-display text-xl font-bold text-ink">Módulos</h2>
          <p className="text-sm text-muted">
            O que aparece no painel desta arena. Agenda fica sempre disponível.
          </p>
        </div>
        {moduleError && (
          <p className="rounded-xl bg-danger/10 px-3 py-2 text-sm text-danger" role="alert">
            {moduleError}
          </p>
        )}
        <ul className="divide-y divide-line overflow-hidden rounded-2xl border border-line bg-white/80">
          {modules.map((m) => (
            <li key={m.id} className="flex items-start gap-3 px-4 py-3 sm:px-5">
              <div className="min-w-0 flex-1">
                <p className="text-sm font-semibold text-ink">{m.label}</p>
                <p className="text-xs text-muted">{m.description}</p>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={m.enabled}
                aria-label={`${m.enabled ? "Desligar" : "Ligar"} ${m.label}`}
                disabled={pending}
                onClick={() => toggleModule(m.id, !m.enabled)}
                className={`relative mt-0.5 h-7 w-12 shrink-0 rounded-full transition ${
                  m.enabled ? "bg-turf" : "bg-line"
                } disabled:opacity-50`}
              >
                <span
                  className={`absolute top-0.5 left-0.5 h-6 w-6 rounded-full bg-white shadow transition ${
                    m.enabled ? "translate-x-5" : "translate-x-0"
                  }`}
                />
              </button>
            </li>
          ))}
        </ul>
      </section>

      <section className="space-y-3 border-t border-line pt-6">
        <div>
          <h2 className="font-display text-xl font-bold text-ink">Usuários vinculados</h2>
          <p className="text-sm text-muted">
            {venue.members.length} vínculo{venue.members.length === 1 ? "" : "s"} com esta arena.
          </p>
        </div>

        {venue.members.length === 0 ? (
          <p className="rounded-xl border border-dashed border-line px-4 py-6 text-center text-sm text-muted">
            Nenhum usuário vinculado ainda.
          </p>
        ) : (
          <ul className="divide-y divide-line overflow-hidden rounded-2xl border border-line bg-white/80">
            {venue.members.map((m) => (
              <li
                key={m.id}
                className="flex flex-wrap items-center gap-x-3 gap-y-2 px-4 py-3 sm:px-5"
              >
                <div className="min-w-0 basis-full sm:basis-0 sm:flex-1">
                  <p className="truncate text-sm font-medium text-ink">{m.user.name}</p>
                  <p className="truncate text-xs text-muted" title={m.user.email}>
                    {m.user.email}
                  </p>
                </div>
                <select
                  className="rounded-lg border border-line bg-white px-2 py-1.5 text-xs font-semibold text-ink"
                  value={m.role}
                  disabled={pending}
                  onChange={(e) => changeRole(m.id, e.target.value)}
                  aria-label={`Papel de ${m.user.name}`}
                >
                  {VENUE_ROLES.map((r) => (
                    <option key={r.value} value={r.value}>
                      {r.label}
                    </option>
                  ))}
                </select>
                <Button
                  type="button"
                  variant="ghost"
                  className="text-danger"
                  disabled={pending}
                  onClick={() => remove(m.id)}
                >
                  Remover
                </Button>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="space-y-3 border-t border-line pt-6">
        <div>
          <h2 className="font-display text-xl font-bold text-ink">Vincular usuário</h2>
          <p className="text-sm text-muted">
            Use um e-mail existente ou crie a conta informando nome e senha.
          </p>
        </div>
        <form onSubmit={linkMember} className="space-y-3 rounded-2xl border border-line bg-white/80 p-4 sm:p-5">
          <div className="grid gap-3 sm:grid-cols-2">
            <Input label="E-mail" name="email" type="email" required className="sm:col-span-2" />
            <Input label="Nome (se conta nova)" name="name" />
            <Input label="Senha (se conta nova)" name="password" type="password" />
            <Select label="Papel" name="role" defaultValue="manager" className="sm:col-span-2">
              {VENUE_ROLES.map((r) => (
                <option key={r.value} value={r.value}>
                  {r.label}
                </option>
              ))}
            </Select>
          </div>
          {error && <p className="text-sm text-danger">{error}</p>}
          <Button type="submit" disabled={pending} variant="secondary">
            {pending ? "Salvando…" : "Vincular"}
          </Button>
        </form>
      </section>
    </div>
  );
}
