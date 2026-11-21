"use client";

import { useEffect, useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Button, Input, Select } from "./ui";
import type { VenueDeletionSummary } from "@/lib/venue-deletion";
import {
  systemDeleteVenueAction,
  systemLinkMemberAction,
  systemRemoveMemberAction,
  systemSetVenueModuleAction,
  systemUpdateMemberRoleAction,
  systemUpdateUserAction,
} from "@/lib/system-actions";
import { resetMemberOnboardingAction } from "@/lib/onboarding-actions";
import type { VenueModuleId } from "@/lib/modules";
import { VENUE_ROLES } from "@/lib/roles";
import type { SubscriptionFields } from "@/lib/subscription";
import { SystemSubscription, type SubscriptionPaymentDTO } from "./system-subscription";
import { FounderOnboardingPanel } from "./onboarding/founder-onboarding";

type MemberDTO = {
  id: string;
  role: string;
  roleLabel: string;
  onboardedAt: string | null;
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
  founderOnboardingCompletedAt: string | null;
  members: MemberDTO[];
  modules: SystemVenueModuleDTO[];
  subscription: SubscriptionFields;
  subscriptionPriceCents: number | null;
  subscriptionPayments: SubscriptionPaymentDTO[];
  today: string;
  deletion: VenueDeletionSummary;
};

function plural(n: number, one: string, many: string) {
  return `${n} ${n === 1 ? one : many}`;
}

function DeleteVenueSection({ venue }: { venue: SystemVenueDetailDTO }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [word, setWord] = useState("");
  const [withSoleUsers, setWithSoleUsers] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const { deletion } = venue;
  const confirmed = word.trim().toLowerCase() === venue.slug;

  function remove() {
    setError(null);
    startTransition(async () => {
      try {
        const result = await systemDeleteVenueAction(venue.id, word, withSoleUsers);
        if (result.ok) router.replace("/sistema");
        else setError(result.error);
      } catch {
        setError("Não foi possível excluir. Verifique a conexão e tente de novo.");
      }
    });
  }

  return (
    <section className="space-y-3 border-t border-line pt-6">
      <div>
        <h2 className="font-display text-xl font-bold text-danger">Excluir arena</h2>
        <p className="text-sm text-muted">Apaga a arena e todos os dados dela. Não dá para desfazer.</p>
      </div>
      {!open ? (
        <Button variant="ghost" className="text-danger hover:text-danger" onClick={() => setOpen(true)}>
          Excluir {venue.name}…
        </Button>
      ) : (
        <div className="space-y-3 rounded-2xl border border-danger/40 bg-danger/5 p-4 sm:p-5">
          <p className="text-sm font-semibold text-ink">Serão apagados:</p>
          <ul className="list-disc space-y-1 pl-5 text-sm text-ink">
            <li>
              {plural(deletion.fields, "espaço", "espaços")} e {plural(deletion.bookings, "reserva", "reservas")}, com
              mensalistas, turmas, eventos e comandas
            </li>
            <li>{plural(deletion.customers, "cliente", "clientes")} e o histórico de pagamentos da assinatura</li>
            <li>o vínculo de {plural(venue.members.length, "usuário", "usuários")} com a arena</li>
          </ul>
          {deletion.soleUsers.length > 0 && (
            <label className="flex items-start gap-2 text-sm text-ink">
              <input
                type="checkbox"
                className="mt-1"
                checked={withSoleUsers}
                onChange={(e) => setWithSoleUsers(e.target.checked)}
              />
              <span>
                Excluir também {deletion.soleUsers.length === 1 ? "a conta" : "as contas"} que só acessa
                {deletion.soleUsers.length === 1 ? "" : "m"} esta arena:{" "}
                <span className="font-semibold">{deletion.soleUsers.map((u) => `${u.name} (${u.email})`).join(", ")}</span>
              </span>
            </label>
          )}
          <Input
            label={`Digite ${venue.slug} para confirmar`}
            value={word}
            onChange={(e) => setWord(e.target.value)}
            autoComplete="off"
          />
          {error && (
            <p className="rounded-xl bg-danger/10 px-3 py-2 text-sm text-danger" role="alert">
              {error}
            </p>
          )}
          <div className="flex flex-wrap gap-2">
            <Button variant="danger" onClick={remove} disabled={!confirmed || pending}>
              {pending ? "Excluindo…" : "Excluir arena"}
            </Button>
            <Button
              variant="secondary"
              onClick={() => {
                setOpen(false);
                setWord("");
                setError(null);
              }}
              disabled={pending}
            >
              Cancelar
            </Button>
          </div>
        </div>
      )}
    </section>
  );
}

/** Nome e senha nova da conta (só admin do sistema; o servidor confere). */
function EditUserForm({ user, onDone }: { user: MemberDTO["user"]; onDone: (message: string) => void }) {
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setError(null);
    const fd = new FormData(e.currentTarget);
    fd.set("userId", user.id);
    startTransition(async () => {
      const result = await systemUpdateUserAction(fd);
      if (!result.ok) setError(result.error);
      else
        onDone(
          result.passwordChanged
            ? "Conta atualizada. A senha antiga deixou de valer e as sessões abertas foram encerradas."
            : "Nome atualizado.",
        );
    });
  }

  return (
    <form onSubmit={submit} className="basis-full space-y-3 rounded-xl border border-line bg-sand/60 p-3">
      <p className="text-xs text-muted">
        Conta <span className="font-semibold text-ink">{user.email}</span>. Vale para todas as arenas em que ela estiver.
      </p>
      <div className="grid gap-3 sm:grid-cols-2">
        <Input label="Nome" name="name" defaultValue={user.name} required minLength={2} maxLength={80} />
        <Input
          label="Nova senha (opcional)"
          name="password"
          type="password"
          minLength={6}
          autoComplete="new-password"
          hint="Em branco: a senha atual continua."
        />
      </div>
      {error && (
        <p className="text-sm text-danger" role="alert">
          {error}
        </p>
      )}
      <div className="flex gap-2">
        <Button type="submit" disabled={pending}>
          {pending ? "Salvando…" : "Salvar"}
        </Button>
        <Button type="button" variant="secondary" disabled={pending} onClick={() => onDone("")}>
          Cancelar
        </Button>
      </div>
    </form>
  );
}

export function SystemVenueDetail({ venue }: { venue: SystemVenueDetailDTO }) {
  const [error, setError] = useState<string | null>(null);
  const [moduleError, setModuleError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const [modules, setModules] = useState(venue.modules);

  useEffect(() => {
    setModules(venue.modules);
  }, [venue.modules]);

  const [confirmExisting, setConfirmExisting] = useState(false);
  const [editingUserId, setEditingUserId] = useState<string | null>(null);
  const [memberNotice, setMemberNotice] = useState<string | null>(null);

  const ownerMember = venue.members.find((m) => m.role === "owner") ?? null;

  function resetOnboarding(memberId: string, label: string) {
    if (!confirm(`Reabrir o onboarding de ${label}? Na próxima entrada o passo a passo aparece de novo.`)) return;
    setMemberNotice(null);
    startTransition(async () => {
      const result = await resetMemberOnboardingAction(memberId);
      if (!result.ok) setMemberNotice(result.error);
      else setMemberNotice(`Onboarding de ${label} reaberto.`);
    });
  }

  function linkMember(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setError(null);
    const form = e.currentTarget;
    const fd = new FormData(form);
    fd.set("venueId", venue.id);
    if (confirmExisting) fd.set("confirmExisting", "true");
    startTransition(async () => {
      const result = await systemLinkMemberAction(fd);
      if (!result.ok) {
        setError(result.error);
        setConfirmExisting("needsConfirm" in result && result.needsConfirm === true);
        return;
      }
      setConfirmExisting(false);
      form.reset();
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

  return (
    <div className="space-y-8">
      <FounderOnboardingPanel
        venue={{
          id: venue.id,
          name: venue.name,
          slug: venue.slug,
          fieldsCount: venue.fieldsCount,
          founderOnboardingCompletedAt: venue.founderOnboardingCompletedAt,
          owner: ownerMember
            ? { name: ownerMember.user.name, email: ownerMember.user.email }
            : null,
        }}
      />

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

      <SystemSubscription
        venueId={venue.id}
        subscription={venue.subscription}
        priceCents={venue.subscriptionPriceCents}
        payments={venue.subscriptionPayments}
        today={venue.today}
      />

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
            {venue.members.length} vínculo{venue.members.length === 1 ? "" : "s"} com esta arena. Remover desfaz só o
            vínculo: a conta continua existindo.
          </p>
        </div>
        {memberNotice && (
          <p className="rounded-xl bg-lime-soft/70 px-3 py-2 text-sm text-ink" role="status">
            {memberNotice}
          </p>
        )}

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
                  disabled={pending}
                  onClick={() => {
                    setMemberNotice(null);
                    setEditingUserId(editingUserId === m.user.id ? null : m.user.id);
                  }}
                >
                  Editar
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  className="text-danger"
                  disabled={pending}
                  onClick={() => remove(m.id)}
                >
                  Remover
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  disabled={pending}
                  onClick={() => resetOnboarding(m.id, m.user.name)}
                >
                  {m.onboardedAt ? "Reabrir onboarding" : "Onboarding pendente"}
                </Button>
                {editingUserId === m.user.id && (
                  <EditUserForm
                    user={m.user}
                    onDone={(message) => {
                      setEditingUserId(null);
                      setMemberNotice(message || null);
                    }}
                  />
                )}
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
            <Input
              label="E-mail"
              name="email"
              type="email"
              required
              className="sm:col-span-2"
              onChange={() => {
                setConfirmExisting(false);
                setError(null);
              }}
            />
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
          {error && (
            <p
              className={`rounded-lg px-3 py-2 text-sm ${confirmExisting ? "bg-amber-50 text-amber-950" : "text-danger"}`}
              role="alert"
            >
              {error}
            </p>
          )}
          <Button type="submit" disabled={pending} variant="secondary">
            {pending ? "Salvando…" : confirmExisting ? "Vincular conta existente" : "Vincular"}
          </Button>
        </form>
      </section>

      <DeleteVenueSection venue={venue} />
    </div>
  );
}
