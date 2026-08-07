"use client";

import { useState, useTransition } from "react";
import Link from "next/link";
import { Button, Input, Select } from "./ui";
import {
  systemCreateUserAction,
  systemCreateVenueAction,
  systemLinkMemberAction,
  systemRemoveMemberAction,
  systemUpdateMemberRoleAction,
} from "@/lib/system-actions";
import { VENUE_ROLES } from "@/lib/roles";

type MemberDTO = {
  id: string;
  role: string;
  roleLabel: string;
  user: { id: string; name: string; email: string };
};

type VenueDTO = {
  id: string;
  name: string;
  slug: string;
  phone: string | null;
  address: string | null;
  openHour: number;
  closeHour: number;
  fieldsCount: number;
  members: MemberDTO[];
};

type UserDTO = {
  id: string;
  name: string;
  email: string;
  isSystemAdmin: boolean;
  memberships: {
    id: string;
    role: string;
    roleLabel: string;
    venue: { id: string; name: string; slug: string };
  }[];
};

export function SystemDashboard({
  venues,
  users,
}: {
  venues: VenueDTO[];
  users: UserDTO[];
}) {
  const [tab, setTab] = useState<"arenas" | "users">("arenas");
  const [selectedVenueId, setSelectedVenueId] = useState<string | null>(
    venues[0]?.id ?? null,
  );
  const selected = venues.find((v) => v.id === selectedVenueId) || null;

  return (
    <div className="space-y-6">
      <nav className="flex flex-wrap gap-2" aria-label="Seções do sistema">
        <TabPill active={tab === "arenas"} onClick={() => setTab("arenas")}>
          Arenas
        </TabPill>
        <TabPill active={tab === "users"} onClick={() => setTab("users")}>
          Usuários
        </TabPill>
      </nav>

      {tab === "arenas" && (
        <div className="grid gap-6 lg:grid-cols-[1fr_1.2fr]">
          <div className="space-y-4">
            <CreateVenueCard />
            <ul className="space-y-2">
              {venues.map((v) => (
                <li key={v.id}>
                  <button
                    type="button"
                    onClick={() => setSelectedVenueId(v.id)}
                    className={`w-full rounded-2xl border px-4 py-3 text-left transition ${
                      selectedVenueId === v.id
                        ? "border-turf bg-turf/5"
                        : "border-line bg-white/70 hover:border-turf/30"
                    }`}
                  >
                    <p className="font-display font-bold text-ink">{v.name}</p>
                    <p className="text-xs text-muted">
                      /{v.slug} · {v.members.length} usuário
                      {v.members.length === 1 ? "" : "s"} · {v.fieldsCount} campos
                    </p>
                  </button>
                </li>
              ))}
            </ul>
          </div>

          <div>
            {selected ? (
              <VenueDetail venue={selected} />
            ) : (
              <p className="rounded-2xl border border-dashed border-line p-6 text-sm text-muted">
                Selecione uma arena.
              </p>
            )}
          </div>
        </div>
      )}

      {tab === "users" && (
        <div className="space-y-4">
          <CreateUserCard />
          <ul className="space-y-3">
            {users.map((u) => (
              <li
                key={u.id}
                className="rounded-2xl border border-line bg-white/70 px-4 py-3"
              >
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <p className="font-display font-bold text-ink">
                      {u.name}
                      {u.isSystemAdmin ? (
                        <span className="ml-2 text-xs font-semibold uppercase tracking-wide text-turf">
                          Admin sistema
                        </span>
                      ) : null}
                    </p>
                    <p className="text-sm text-muted">{u.email}</p>
                  </div>
                </div>
                {u.memberships.length > 0 ? (
                  <ul className="mt-2 space-y-1">
                    {u.memberships.map((m) => (
                      <li key={m.id} className="text-xs text-muted">
                        {m.roleLabel} ·{" "}
                        <Link
                          href={`/a/${m.venue.slug}/admin`}
                          className="font-semibold text-turf hover:underline"
                        >
                          {m.venue.name}
                        </Link>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="mt-2 text-xs text-muted">Sem vínculo com arena</p>
                )}
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}

function TabPill({
  active,
  onClick,
  children,
}: {
  active: boolean;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`rounded-full px-4 py-2 text-sm font-semibold transition ${
        active
          ? "bg-turf text-on-turf"
          : "border border-line bg-white/80 text-muted hover:bg-lime-soft/50"
      }`}
    >
      {children}
    </button>
  );
}

function CreateVenueCard() {
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setError(null);
    const fd = new FormData(e.currentTarget);
    startTransition(async () => {
      const result = await systemCreateVenueAction(fd);
      if (!result.ok) setError(result.error);
      else (e.target as HTMLFormElement).reset();
    });
  }

  return (
    <form
      onSubmit={onSubmit}
      className="space-y-3 rounded-2xl border border-dashed border-line bg-white/40 p-4"
    >
      <p className="font-display text-base font-bold text-ink">Nova arena</p>
      <Input label="Nome" name="name" required />
      <Input label="Slug" name="slug" hint="Opcional — gera a partir do nome" />
      <Input label="Dono — nome" name="ownerName" required />
      <Input label="Dono — e-mail" name="ownerEmail" type="email" required />
      <Input
        label="Dono — senha (se e-mail novo)"
        name="ownerPassword"
        type="password"
        placeholder="admin123"
      />
      {error && <p className="text-sm text-danger">{error}</p>}
      <Button type="submit" disabled={pending} className="w-full">
        {pending ? "Criando…" : "Criar arena + dono"}
      </Button>
    </form>
  );
}

function CreateUserCard() {
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setError(null);
    const fd = new FormData(e.currentTarget);
    startTransition(async () => {
      const result = await systemCreateUserAction(fd);
      if (!result.ok) setError(result.error);
      else (e.target as HTMLFormElement).reset();
    });
  }

  return (
    <form
      onSubmit={onSubmit}
      className="space-y-3 rounded-2xl border border-dashed border-line bg-white/40 p-4"
    >
      <p className="font-display text-base font-bold text-ink">Novo usuário</p>
      <div className="grid gap-3 sm:grid-cols-2">
        <Input label="Nome" name="name" required />
        <Input label="E-mail" name="email" type="email" required />
        <Input label="Senha" name="password" type="password" required minLength={6} />
        <label className="flex items-end gap-2 pb-2 text-sm text-ink">
          <input type="checkbox" name="isSystemAdmin" className="accent-turf" />
          Admin do sistema
        </label>
      </div>
      {error && <p className="text-sm text-danger">{error}</p>}
      <Button type="submit" disabled={pending}>
        {pending ? "Criando…" : "Criar usuário"}
      </Button>
    </form>
  );
}

function VenueDetail({ venue }: { venue: VenueDTO }) {
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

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

  return (
    <div className="space-y-4 rounded-2xl border border-line bg-white/80 p-4">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h2 className="font-display text-xl font-bold text-ink">{venue.name}</h2>
          <p className="text-sm text-muted">
            /{venue.slug} · {venue.openHour}:00–{venue.closeHour}:00
          </p>
          {venue.address && <p className="text-xs text-muted">{venue.address}</p>}
        </div>
        <Link
          href={`/a/${venue.slug}/admin`}
          className="text-sm font-semibold text-turf hover:underline"
        >
          Abrir painel →
        </Link>
      </div>

      <div>
        <h3 className="text-sm font-semibold text-ink">Usuários vinculados</h3>
        <ul className="mt-2 space-y-2">
          {venue.members.map((m) => (
            <li
              key={m.id}
              className="flex flex-wrap items-center gap-2 rounded-xl border border-line bg-sand/50 px-3 py-2"
            >
              <div className="min-w-0 flex-1">
                <p className="text-sm font-medium text-ink">{m.user.name}</p>
                <p className="text-xs text-muted">{m.user.email}</p>
              </div>
              <select
                className="rounded-lg border border-line bg-white px-2 py-1.5 text-xs font-semibold text-ink"
                value={m.role}
                disabled={pending}
                onChange={(e) => changeRole(m.id, e.target.value)}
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
      </div>

      <form onSubmit={linkMember} className="space-y-3 border-t border-line pt-4">
        <p className="text-sm font-semibold text-ink">Vincular usuário</p>
        <Input label="E-mail" name="email" type="email" required />
        <Input label="Nome (se conta nova)" name="name" />
        <Input label="Senha (se conta nova)" name="password" type="password" />
        <Select label="Papel" name="role" defaultValue="manager">
          {VENUE_ROLES.map((r) => (
            <option key={r.value} value={r.value}>
              {r.label}
            </option>
          ))}
        </Select>
        {error && <p className="text-sm text-danger">{error}</p>}
        <Button type="submit" disabled={pending} variant="secondary">
          {pending ? "Salvando…" : "Vincular"}
        </Button>
      </form>
    </div>
  );
}
