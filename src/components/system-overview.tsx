"use client";

import { useState, useTransition, type ReactNode } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { format, parseISO } from "date-fns";
import { ptBR } from "date-fns/locale";
import { WhatsAppIcon } from "./whatsapp-icon";
import { CreateVenueCard } from "./system-create-venue";
import { systemRegisterSubscriptionPaymentAction } from "@/lib/system-actions";
import {
  SUBSCRIPTION_GRACE_DAYS,
  SUBSCRIPTION_PAYMENT_METHODS,
  SUBSCRIPTION_PLAN_LABEL,
  isSubscriptionPlan,
  renewalPeriod,
  subscriptionPaymentMethodLabel,
} from "@/lib/subscription";
import { ATTENTION_DAYS, type OverviewVenueRow, type SubscriptionOverview } from "@/lib/subscription-overview";
import { centsToInput, formatBRL, parseBRLToCents } from "@/lib/money";
import { addDaysISO } from "@/lib/time";
import { whatsappHref } from "@/lib/whatsapp";

export type OverviewRecentPayment = {
  id: string;
  paidOn: string;
  amountCents: number;
  method: string;
  partial: boolean;
  venueId: string;
  venueName: string;
};

type Tone = "danger" | "pendente" | "ouro" | "grama" | "neutral";
type Filter = "all" | "paying" | "trial" | "cancelled";

/* ───────── Formatação ───────── */

/** "R$ 149" quando redondo, "R$ 149,90" quando não. */
function money(cents: number) {
  return formatBRL(cents).replace(/,00$/, "");
}

function shortDate(dateISO: string, today: string) {
  return format(parseISO(dateISO), dateISO.slice(0, 4) === today.slice(0, 4) ? "dd/MM" : "dd/MM/yyyy");
}

function days(n: number) {
  return n === 1 ? "1 dia" : `${n} dias`;
}

function capitalize(text: string) {
  return text.charAt(0).toUpperCase() + text.slice(1);
}

const GENERIC_WORDS = new Set(["arena", "quadra", "society", "clube", "club", "do", "da", "de", "dos", "das", "e"]);

/** "Arena Beira Rio" → BR, "Society do Zé" → ZÉ, "Arena Teste" → TE. */
function initials(name: string) {
  const words = name.split(/\s+/).filter(Boolean);
  const meaningful = words.filter((w) => !GENERIC_WORDS.has(w.toLowerCase()));
  const pick = meaningful.length > 0 ? meaningful : words;
  const text = pick.length >= 2 ? pick[0][0] + pick[1][0] : (pick[0] ?? "").slice(0, 2);
  return text.toUpperCase();
}

function status(row: OverviewVenueRow): { label: string; tone: Tone } {
  switch (row.kind) {
    case "expired":
      return { label: "Vencida", tone: "danger" };
    case "grace":
      return { label: "Em carência", tone: "pendente" };
    case "active":
      return row.daysToEnd !== null && row.daysToEnd <= ATTENTION_DAYS
        ? { label: "Vence em breve", tone: "ouro" }
        : { label: "Em dia", tone: "grama" };
    case "trial":
      return { label: "Trial", tone: "neutral" };
    case "suspended":
      return { label: "Suspensa", tone: "danger" };
    case "cancelled":
      return { label: "Cancelada", tone: "neutral" };
    default:
      return { label: "Sem assinatura", tone: "neutral" };
  }
}

function situation(row: OverviewVenueRow, today: string): string {
  const end = row.currentPeriodEnd;
  const d = row.daysToEnd;
  if (!end || d === null) return row.kind === "unset" ? "Assinatura não configurada" : "Sem vencimento";
  switch (row.kind) {
    case "expired":
      return `Vencida há ${days(-d)} · desde ${shortDate(end, today)}`;
    case "grace":
      return `Venceu há ${days(-d)} · carência até ${shortDate(addDaysISO(end, SUBSCRIPTION_GRACE_DAYS), today)}`;
    case "active":
      if (d === 0) return "Vence hoje";
      if (d <= ATTENTION_DAYS) return `Vence em ${days(d)} · ${shortDate(end, today)}`;
      return `Válida até ${shortDate(end, today)}`;
    case "trial":
      if (d <= ATTENTION_DAYS) return d === 0 ? "Trial termina hoje" : `Trial termina em ${days(d)}`;
      return `Trial até ${shortDate(end, today)}`;
    case "cancelled":
      return "Assinatura cancelada";
    case "suspended":
      return "Assinatura suspensa";
    default:
      return "";
  }
}

function chargeMessage(row: OverviewVenueRow, today: string) {
  const value = row.priceCents !== null ? ` (${money(row.priceCents)})` : "";
  const end = row.currentPeriodEnd ? shortDate(row.currentPeriodEnd, today) : "";
  if (row.kind === "expired" || row.kind === "grace") {
    return `Olá! Aqui é do ArenaOps. A assinatura da ${row.name}${value} venceu em ${end} e ainda não consta como paga. Consegue regularizar? Se já pagou, me manda o comprovante, por favor.`;
  }
  return `Olá! Aqui é do ArenaOps. Passando para lembrar que a assinatura da ${row.name}${value} vence em ${end}.`;
}

const TONE_CHIP: Record<Tone, string> = {
  danger: "bg-danger/10 text-danger",
  pendente: "bg-pendente/12 text-pendente",
  ouro: "bg-ouro/15 text-[#8a5f22]",
  grama: "bg-grama/10 text-grama",
  neutral: "bg-areia-soft text-tinta-muted",
};

const TONE_DOT: Record<Tone, string> = {
  danger: "bg-danger",
  pendente: "bg-pendente",
  ouro: "bg-ouro",
  grama: "bg-grama",
  neutral: "bg-tinta-muted/50",
};

function StatusChip({ row }: { row: OverviewVenueRow }) {
  const s = status(row);
  return (
    <span
      className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-full px-2 py-0.5 text-[11px] font-semibold ${TONE_CHIP[s.tone]}`}
    >
      <span aria-hidden className={`h-1.5 w-1.5 rounded-full ${TONE_DOT[s.tone]}`} />
      {s.label}
    </span>
  );
}

function Avatar({ name, muted }: { name: string; muted?: boolean }) {
  return (
    <span
      aria-hidden
      className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-xs font-bold ${
        muted ? "bg-areia-soft text-tinta-muted" : "bg-grama/10 text-grama"
      }`}
    >
      {initials(name)}
    </span>
  );
}

/* ───────── Tela ───────── */

export function SystemOverview({
  overview,
  recentPayments,
  today,
}: {
  overview: SubscriptionOverview;
  recentPayments: OverviewRecentPayment[];
  today: string;
}) {
  const toCharge = overview.rows.filter((r) => r.attention);

  return (
    <div className="space-y-8">
      <Hero overview={overview} today={today} />
      <ToCharge rows={toCharge} today={today} />
      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_340px] lg:items-start">
        <VenueTable rows={overview.rows} today={today} />
        <div className="space-y-6">
          <MonthsCard months={overview.months} today={today} yearCents={overview.receivedThisYearCents} />
          <RecentCard payments={recentPayments} today={today} />
        </div>
      </div>
    </div>
  );
}

function Hero({ overview, today }: { overview: SubscriptionOverview; today: string }) {
  const month = format(parseISO(today), "MMMM", { locale: ptBR });
  const lastMonth = format(parseISO(`${overview.months[overview.months.length - 2]?.key ?? today.slice(0, 7)}-01`), "MMMM", {
    locale: ptBR,
  });
  const prev = overview.receivedLastMonthCents;
  const delta = prev > 0 ? Math.round(((overview.receivedThisMonthCents - prev) / prev) * 100) : null;

  return (
    <section className="overflow-hidden rounded-[24px] bg-grama-escura text-areia-surface">
      <div className="grid gap-6 p-6 sm:p-8 lg:grid-cols-[1.1fr_1.6fr] lg:items-end lg:gap-10">
        <div>
          <p className="text-[11px] font-bold uppercase tracking-[0.14em] text-limao/80">Receita recorrente</p>
          <p className="mt-2 font-display text-5xl font-bold leading-none tracking-tight tabular-nums sm:text-6xl">
            {money(overview.mrrCents)}
            <span className="ml-1.5 align-baseline font-sans text-lg font-semibold text-areia-surface/60">/mês</span>
          </p>
          <p className="mt-3 text-sm text-areia-surface/70">
            {overview.payingCount} {overview.payingCount === 1 ? "arena pagante" : "arenas pagantes"}
            {overview.mrrCents > 0 && <> · {money(overview.mrrCents * 12)} por ano</>}
          </p>
          {overview.payingWithoutPrice > 0 && (
            <p className="mt-3 inline-flex rounded-full bg-ouro/20 px-2.5 py-1 text-xs font-semibold text-[#f2cf98]">
              {overview.payingWithoutPrice}{" "}
              {overview.payingWithoutPrice === 1 ? "pagante sem valor definido" : "pagantes sem valor definido"}
            </p>
          )}
        </div>

        <dl className="grid grid-cols-3 gap-4 border-t border-areia-surface/10 pt-5 lg:border-l lg:border-t-0 lg:pl-10 lg:pt-0">
          <HeroStat label={`Recebido em ${month}`} value={money(overview.receivedThisMonthCents)}>
            {delta === null ? (
              <span>
                {capitalize(lastMonth)}: {money(prev)}
              </span>
            ) : (
              <span className={delta >= 0 ? "text-limao" : "text-[#f2b6a0]"}>
                {delta >= 0 ? "↑" : "↓"} {Math.abs(delta)}% sobre {lastMonth}
              </span>
            )}
          </HeroStat>
          <HeroStat
            label="Em atraso"
            value={money(overview.overdue.cents)}
            valueClassName={overview.overdue.count > 0 ? "text-[#f2b6a0]" : undefined}
          >
            {overview.overdue.count === 0
              ? "Ninguém atrasado"
              : `${overview.overdue.count} ${overview.overdue.count === 1 ? "arena" : "arenas"}`}
          </HeroStat>
          <HeroStat label="Renova em 30 dias" value={money(overview.renewals.cents)}>
            {overview.renewals.count === 0
              ? "Nenhuma arena"
              : `${overview.renewals.count} ${overview.renewals.count === 1 ? "arena" : "arenas"}`}
          </HeroStat>
        </dl>
      </div>
    </section>
  );
}

function HeroStat({
  label,
  value,
  valueClassName = "",
  children,
}: {
  label: string;
  value: string;
  valueClassName?: string;
  children: ReactNode;
}) {
  return (
    <div className="min-w-0">
      <dt className="min-h-[2.5em] text-[11px] font-semibold leading-tight text-areia-surface/60 lg:min-h-0">{label}</dt>
      <dd className={`mt-1.5 font-display text-xl font-bold tabular-nums sm:text-2xl ${valueClassName}`}>{value}</dd>
      <dd className="mt-1 text-[11px] leading-tight text-areia-surface/60 sm:text-xs">{children}</dd>
    </div>
  );
}

/* ───────── Para cobrar ───────── */

function ToCharge({ rows, today }: { rows: OverviewVenueRow[]; today: string }) {
  const [openId, setOpenId] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  return (
    <section className="space-y-3">
      <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
        <h2 className="font-display text-xl font-bold text-tinta">Para cobrar</h2>
        <p className="text-sm text-tinta-muted">Vencidas e vencendo em até {ATTENTION_DAYS} dias</p>
      </div>

      {notice && (
        <div
          role="status"
          className="flex items-center justify-between gap-3 rounded-2xl bg-grama/10 px-4 py-2.5 text-sm font-semibold text-grama"
        >
          <span>{notice}</span>
          <button
            type="button"
            onClick={() => setNotice(null)}
            aria-label="Fechar aviso"
            className="rounded-full px-2 text-grama/70 transition hover:text-grama"
          >
            ✕
          </button>
        </div>
      )}

      {rows.length === 0 ? (
        <div className="flex items-center gap-3 rounded-[18px] border border-areia-line bg-areia-surface px-5 py-4">
          <span aria-hidden className="flex h-9 w-9 items-center justify-center rounded-full bg-grama/10 text-grama">
            ✓
          </span>
          <div>
            <p className="text-sm font-semibold text-tinta">Tudo em dia</p>
            <p className="text-sm text-tinta-muted">Nenhuma arena vencida ou vencendo nos próximos {ATTENTION_DAYS} dias.</p>
          </div>
        </div>
      ) : (
        <ul className="divide-y divide-areia-line overflow-hidden rounded-[18px] border border-areia-line bg-areia-surface">
          {rows.map((row) => {
            const tone = status(row).tone;
            const wa = row.phone ? whatsappHref(row.phone, chargeMessage(row, today)) : null;
            return (
              <li key={row.id} className="relative">
                <span aria-hidden className={`absolute inset-y-0 left-0 w-1 ${TONE_DOT[tone]}`} />
                <div className="flex flex-col gap-3 py-4 pl-5 pr-4 sm:flex-row sm:items-center sm:gap-4 sm:pr-5">
                  <div className="flex min-w-0 flex-1 items-center gap-3">
                    <Avatar name={row.name} />
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <p className="truncate font-semibold text-tinta">{row.name}</p>
                        <StatusChip row={row} />
                      </div>
                      <p className="mt-0.5 text-sm text-tinta-muted">{situation(row, today)}</p>
                    </div>
                  </div>
                  <div className="flex items-center gap-2 sm:gap-3">
                      <p className="mr-auto font-display text-lg font-bold tabular-nums text-tinta sm:mr-2">
                        {row.priceCents !== null ? money(row.priceCents) : "—"}
                      </p>
                      {wa ? (
                        <a
                          href={wa}
                          target="_blank"
                          rel="noopener noreferrer"
                          aria-label={`Cobrar ${row.name} no WhatsApp`}
                          className="inline-flex h-10 items-center gap-2 rounded-full border border-areia-line px-3.5 text-sm font-semibold text-tinta transition hover:border-grama/40 hover:bg-areia-soft"
                        >
                          <WhatsAppIcon className="h-4 w-4 text-grama" />
                          <span className="hidden sm:inline">Cobrar</span>
                        </a>
                      ) : null}
                      <button
                        type="button"
                        onClick={() => setOpenId(openId === row.id ? null : row.id)}
                        aria-expanded={openId === row.id}
                        disabled={row.priceCents === null || !isSubscriptionPlan(row.plan)}
                        className="inline-flex h-10 items-center rounded-full bg-grama px-4 text-sm font-semibold text-areia-surface transition hover:bg-grama-escura disabled:opacity-40"
                      >
                        {openId === row.id ? "Fechar" : "Registrar pagamento"}
                      </button>
                  </div>
                </div>
                {openId === row.id && (
                  <InlinePayment
                    row={row}
                    today={today}
                    onCancel={() => setOpenId(null)}
                    onDone={(message) => {
                      setOpenId(null);
                      setNotice(`${row.name}: ${message}`);
                    }}
                  />
                )}
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}

function InlinePayment({
  row,
  today,
  onCancel,
  onDone,
}: {
  row: OverviewVenueRow;
  today: string;
  onCancel: () => void;
  onDone: (message: string) => void;
}) {
  const router = useRouter();
  const price = row.priceCents ?? 0;
  const plan = isSubscriptionPlan(row.plan) ? row.plan : "mensal";
  const [paidOn, setPaidOn] = useState(today);
  const [amount, setAmount] = useState(centsToInput(price));
  const [method, setMethod] = useState("pix");
  const [error, setError] = useState<string | null>(null);
  const [needsConfirm, setNeedsConfirm] = useState(false);
  const [pending, startTransition] = useTransition();

  const cents = parseBRLToCents(amount);
  const partial = typeof cents === "number" && cents < price;
  const period = paidOn && paidOn <= today ? renewalPeriod({ currentPeriodEnd: row.currentPeriodEnd, plan, paidOn }) : null;
  const doneMessage = (end: string | null, isPartial: boolean) =>
    isPartial || !end
      ? "Pagamento parcial registrado · não renovou"
      : `Pagamento registrado · válida até ${shortDate(end, today)}`;

  function submit(confirmPartial: boolean) {
    setError(null);
    const fd = new FormData();
    fd.set("venueId", row.id);
    fd.set("paidOn", paidOn);
    fd.set("amount", amount);
    fd.set("method", method);
    if (confirmPartial) fd.set("confirmPartial", "true");
    startTransition(async () => {
      const result = await systemRegisterSubscriptionPaymentAction(fd);
      if (!result.ok) {
        setError(result.error);
        setNeedsConfirm("needsConfirm" in result && !!result.needsConfirm);
        return;
      }
      onDone(doneMessage(result.periodEnd ?? null, result.partial));
      router.refresh();
    });
  }

  const field = "h-10 w-full rounded-xl border border-areia-line bg-areia-surface px-3 text-sm text-tinta outline-none transition focus:border-grama focus:ring-2 focus:ring-grama/15";

  return (
    <form
      className="mx-4 mb-4 rounded-2xl bg-areia-soft/70 p-4 sm:mx-5"
      onSubmit={(e) => {
        e.preventDefault();
        submit(false);
      }}
    >
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-[1fr_1fr_1fr_auto] sm:items-end">
        <label className="block space-y-1">
          <span className="text-xs font-semibold text-tinta-muted">Data</span>
          <input
            type="date"
            required
            max={today}
            value={paidOn}
            onChange={(e) => {
              setPaidOn(e.target.value);
              setNeedsConfirm(false);
            }}
            className={field}
          />
        </label>
        <label className="block space-y-1">
          <span className="text-xs font-semibold text-tinta-muted">Valor (R$)</span>
          <input
            inputMode="decimal"
            required
            value={amount}
            onChange={(e) => {
              setAmount(e.target.value);
              setNeedsConfirm(false);
            }}
            className={`${field} tabular-nums`}
          />
        </label>
        <label className="col-span-2 block space-y-1 sm:col-span-1">
          <span className="text-xs font-semibold text-tinta-muted">Forma</span>
          <select value={method} onChange={(e) => setMethod(e.target.value)} className={field}>
            {SUBSCRIPTION_PAYMENT_METHODS.map((m) => (
              <option key={m.value} value={m.value}>
                {m.label}
              </option>
            ))}
          </select>
        </label>
        <div className="col-span-2 flex gap-2 sm:col-span-1">
          <button
            type="button"
            onClick={onCancel}
            disabled={pending}
            className="h-10 flex-1 rounded-full px-4 text-sm font-semibold text-tinta-muted transition hover:bg-areia-surface hover:text-tinta sm:flex-none"
          >
            Cancelar
          </button>
          {needsConfirm ? (
            <button
              type="button"
              onClick={() => submit(true)}
              disabled={pending}
              className="h-10 flex-1 rounded-full bg-pendente px-4 text-sm font-semibold text-areia-surface transition hover:brightness-95 sm:flex-none"
            >
              {pending ? "Salvando…" : "Registrar parcial"}
            </button>
          ) : (
            <button
              type="submit"
              disabled={pending}
              className="h-10 flex-1 rounded-full bg-grama px-5 text-sm font-semibold text-areia-surface transition hover:bg-grama-escura sm:flex-none"
            >
              {pending ? "Salvando…" : "Confirmar"}
            </button>
          )}
        </div>
      </div>
      <p className={`mt-3 text-sm ${error || partial ? "text-pendente" : "text-tinta-muted"}`} role={error ? "alert" : undefined}>
        {error ??
          (partial
            ? `Abaixo do combinado (${money(price)}): fica como parcial e não renova.`
            : period
              ? `${SUBSCRIPTION_PLAN_LABEL[plan]} · renova de ${shortDate(period.periodStart, today)} a ${shortDate(period.periodEnd, today)}`
              : "Escolha a data do pagamento.")}
      </p>
    </form>
  );
}

/* ───────── Arenas ───────── */

const FILTERS: { id: Filter; label: string; match: (r: OverviewVenueRow) => boolean }[] = [
  { id: "all", label: "Ativas", match: (r) => r.kind !== "cancelled" },
  { id: "paying", label: "Pagantes", match: (r) => r.kind === "active" || r.kind === "grace" },
  { id: "trial", label: "Trial", match: (r) => r.kind === "trial" },
  { id: "cancelled", label: "Canceladas", match: (r) => r.kind === "cancelled" },
];

function VenueTable({ rows, today }: { rows: OverviewVenueRow[]; today: string }) {
  const [filter, setFilter] = useState<Filter>("all");
  const [creating, setCreating] = useState(false);
  const active = FILTERS.find((f) => f.id === filter) ?? FILTERS[0];
  // Quem precisa de cobrança já está no topo; aqui a lista é um índice em ordem alfabética.
  const visible = rows
    .filter(active.match)
    .sort((a, b) => Number(a.kind === "cancelled") - Number(b.kind === "cancelled") || a.name.localeCompare(b.name, "pt-BR"));

  return (
    <section className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-3">
          <h2 className="font-display text-xl font-bold text-tinta">Arenas</h2>
          <div role="group" aria-label="Filtrar arenas" className="flex rounded-full bg-areia-soft p-1">
            {FILTERS.map((f) => {
              const count = rows.filter(f.match).length;
              if (count === 0 && f.id !== "all") return null;
              const isActive = f.id === filter;
              return (
                <button
                  key={f.id}
                  type="button"
                  onClick={() => setFilter(f.id)}
                  aria-pressed={isActive}
                  className={`rounded-full px-3 py-1.5 text-xs font-semibold transition sm:text-sm ${
                    isActive ? "bg-areia-surface text-tinta shadow-sm" : "text-tinta-muted hover:text-tinta"
                  }`}
                >
                  {f.label} <span className="tabular-nums text-tinta-muted">{count}</span>
                </button>
              );
            })}
          </div>
        </div>
        <button
          type="button"
          onClick={() => setCreating((v) => !v)}
          className="inline-flex h-10 items-center rounded-full border border-areia-line bg-areia-surface px-4 text-sm font-semibold text-tinta transition hover:border-grama/40"
        >
          {creating ? "Cancelar" : "+ Nova arena"}
        </button>
      </div>

      {creating && <CreateVenueCard />}

      <div className="overflow-hidden rounded-[18px] border border-areia-line bg-areia-surface">
        <div className="hidden grid-cols-[minmax(0,1.5fr)_minmax(0,1.3fr)_minmax(0,0.9fr)_minmax(0,1fr)] gap-4 border-b border-areia-line px-5 py-2.5 text-[11px] font-bold uppercase tracking-wider text-tinta-muted md:grid">
          <span>Arena</span>
          <span>Situação</span>
          <span>Plano</span>
          <span className="text-right">Último pagamento</span>
        </div>
        {visible.length === 0 ? (
          <p className="px-5 py-8 text-center text-sm text-tinta-muted">Nenhuma arena neste filtro.</p>
        ) : (
          <ul className="divide-y divide-areia-line">
            {visible.map((row) => {
              const muted = row.kind === "cancelled" || row.kind === "suspended";
              const plan = isSubscriptionPlan(row.plan) ? SUBSCRIPTION_PLAN_LABEL[row.plan] : "Sem plano";
              const content = (
                <div
                  className={`grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4 gap-y-1 px-5 py-3.5 transition md:grid-cols-[minmax(0,1.5fr)_minmax(0,1.3fr)_minmax(0,0.9fr)_minmax(0,1fr)] ${
                    muted ? "opacity-60" : ""
                  } hover:bg-areia/60`}
                >
                  <div className="flex min-w-0 items-center gap-3">
                    <Avatar name={row.name} muted={muted} />
                    <div className="min-w-0">
                      <p className="truncate font-semibold text-tinta">{row.name}</p>
                      <p className="truncate text-xs text-tinta-muted md:hidden">{situation(row, today)}</p>
                    </div>
                  </div>
                  <div className="justify-self-end md:justify-self-start">
                    <StatusChip row={row} />
                    <p className="mt-1 hidden text-xs text-tinta-muted md:block">{situation(row, today)}</p>
                  </div>
                  <p className="col-span-2 pl-12 text-xs text-tinta-muted md:col-span-1 md:pl-0 md:text-sm">
                    <span className="md:block md:text-tinta">{plan}</span>
                    <span className="md:hidden"> · </span>
                    {row.monthlyCents !== null ? (
                      <span className="tabular-nums">{money(row.monthlyCents)}/mês</span>
                    ) : row.kind === "trial" ? (
                      <span>sem cobrança (trial)</span>
                    ) : (
                      <span className="font-semibold text-pendente">valor não definido</span>
                    )}
                    {row.lastPayment && (
                      <span className="md:hidden">
                        {" "}
                        · pago {shortDate(row.lastPayment.paidOn, today)}
                      </span>
                    )}
                  </p>
                  <div className="hidden text-right md:block">
                    {row.lastPayment ? (
                      <>
                        <p className="text-sm font-semibold tabular-nums text-tinta">{money(row.lastPayment.amountCents)}</p>
                        <p className="text-xs text-tinta-muted">{shortDate(row.lastPayment.paidOn, today)}</p>
                      </>
                    ) : (
                      <p className="text-xs text-tinta-muted">Nenhum ainda</p>
                    )}
                  </div>
                </div>
              );
              return (
                <li key={row.id}>
                  <Link href={`/sistema/arenas/${row.id}`}>{content}</Link>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </section>
  );
}

/* ───────── Lateral ───────── */

function MonthsCard({
  months,
  today,
  yearCents,
}: {
  months: SubscriptionOverview["months"];
  today: string;
  yearCents: number;
}) {
  const firstWithData = months.findIndex((m) => m.cents > 0);
  const shown = firstWithData === -1 ? [] : months.slice(firstWithData);
  const [selected, setSelected] = useState(shown.length - 1);
  const max = Math.max(1, ...shown.map((m) => m.cents));
  const current = shown[Math.min(Math.max(selected, 0), shown.length - 1)];
  const label = (key: string, pattern: string) => format(parseISO(`${key}-01`), pattern, { locale: ptBR }).replace(".", "");

  return (
    <section className="rounded-[18px] border border-areia-line bg-areia-surface p-5">
      <div className="flex items-baseline justify-between gap-2">
        <h2 className="font-display text-base font-bold text-tinta">Recebido por mês</h2>
        <p className="text-xs text-tinta-muted">
          {today.slice(0, 4)}: <span className="font-semibold tabular-nums text-tinta">{money(yearCents)}</span>
        </p>
      </div>

      {shown.length === 0 ? (
        <p className="mt-3 text-sm text-tinta-muted">Os pagamentos registrados aparecem aqui, mês a mês.</p>
      ) : shown.length === 1 ? (
        <div className="mt-4">
          <p className="font-display text-3xl font-bold tabular-nums text-tinta">{money(shown[0].cents)}</p>
          <p className="mt-1 text-sm text-tinta-muted">
            {capitalize(label(shown[0].key, "MMMM"))} é o primeiro mês com pagamento. O gráfico aparece a partir do
            segundo.
          </p>
        </div>
      ) : (
        <>
          <p className="mt-3 text-sm text-tinta" aria-live="polite">
            {capitalize(label(current.key, "MMMM"))} ·{" "}
            <span className="font-semibold tabular-nums">{money(current.cents)}</span>
          </p>
          <div className="mt-3 flex h-28 items-end gap-1.5">
            {shown.map((m, i) => {
              const isSelected = m === current;
              return (
                <button
                  key={m.key}
                  type="button"
                  onClick={() => setSelected(i)}
                  aria-pressed={isSelected}
                  aria-label={`${label(m.key, "MMMM 'de' yyyy")}: ${money(m.cents)}`}
                  className="group flex h-full min-w-0 flex-1 flex-col items-center justify-end gap-1.5"
                >
                  <span
                    className={`w-full rounded-t-md transition ${
                      isSelected ? "bg-grama" : m.cents === 0 ? "bg-areia-line" : "bg-grama/25 group-hover:bg-grama/45"
                    }`}
                    style={{ height: `${m.cents === 0 ? 3 : Math.max(8, (m.cents / max) * 100)}%` }}
                  />
                  <span className={`text-[10px] ${isSelected ? "font-bold text-tinta" : "text-tinta-muted"}`}>
                    {label(m.key, "MMM")}
                  </span>
                </button>
              );
            })}
          </div>
        </>
      )}
    </section>
  );
}

function RecentCard({ payments, today }: { payments: OverviewRecentPayment[]; today: string }) {
  return (
    <section className="rounded-[18px] border border-areia-line bg-areia-surface p-5">
      <h2 className="font-display text-base font-bold text-tinta">Últimos pagamentos</h2>
      {payments.length === 0 ? (
        <p className="mt-3 text-sm text-tinta-muted">Nenhum pagamento registrado ainda.</p>
      ) : (
        <ul className="mt-2 divide-y divide-areia-line">
          {payments.map((p) => {
            const content = (
              <div className="flex items-center justify-between gap-3 py-2.5">
                <div className="min-w-0">
                  <p className="truncate text-sm font-semibold text-tinta">{p.venueName}</p>
                  <p className="text-xs text-tinta-muted">
                    {shortDate(p.paidOn, today)} · {subscriptionPaymentMethodLabel(p.method)}
                    {p.partial && <span className="font-semibold text-pendente"> · parcial</span>}
                  </p>
                </div>
                <p className="shrink-0 text-sm font-bold tabular-nums text-tinta">{money(p.amountCents)}</p>
              </div>
            );
            return (
              <li key={p.id}>
                <Link href={`/sistema/arenas/${p.venueId}`}>{content}</Link>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
