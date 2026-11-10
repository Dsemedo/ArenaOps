"use client";

import { useRef, useState, useTransition } from "react";
import { format, parseISO } from "date-fns";
import { Badge, Button, Input, Select, Textarea } from "./ui";
import { Sheet } from "./admin-panels";
import { DateField } from "./date-field";
import {
  systemRegisterSubscriptionPaymentAction,
  systemUpdateVenueSubscriptionAction,
  systemVoidSubscriptionPaymentAction,
} from "@/lib/system-actions";
import {
  SUBSCRIPTION_ACCESS_LABEL,
  SUBSCRIPTION_GRACE_DAYS,
  SUBSCRIPTION_NOTE_MAX,
  SUBSCRIPTION_PAYMENT_METHODS,
  SUBSCRIPTION_PLAN_LABEL,
  SUBSCRIPTION_PLANS,
  SUBSCRIPTION_STATUS_LABEL,
  SUBSCRIPTION_STATUSES,
  isSubscriptionPlan,
  monthlyEquivalentCents,
  renewalPeriod,
  subscriptionAccessKind,
  subscriptionAccessTone,
  subscriptionPaymentMethodLabel,
  type SubscriptionAccessKind,
  type SubscriptionFields,
} from "@/lib/subscription";
import { daysBetweenISO } from "@/lib/class-billing";
import { centsToInput, formatBRL, parseBRLToCents } from "@/lib/money";
import { formatShortDate } from "@/lib/time";

function accessBadgeTone(kind: SubscriptionAccessKind): "default" | "lime" | "muted" | "danger" | "warning" {
  const tone = subscriptionAccessTone(kind);
  if (tone === "ok") return "lime";
  if (tone === "warn") return "warning";
  if (tone === "danger") return "danger";
  return "muted";
}

function inDays(n: number) {
  return n === 1 ? "1 dia" : `${n} dias`;
}

/** "Vence em 3 dias (12/11)", "Vencida desde 02/11"… */
function subscriptionSituation(row: { kind: SubscriptionAccessKind; currentPeriodEnd: string | null; daysToEnd: number | null }) {
  const end = row.currentPeriodEnd ? formatShortDate(row.currentPeriodEnd) : null;
  const days = row.daysToEnd;
  switch (row.kind) {
    case "expired":
      return end ? `Vencida desde ${end}` : "Vencida";
    case "grace":
      return end ? `Venceu em ${end} · em carência` : "Em carência";
    case "active":
      if (days === 0) return "Vence hoje";
      if (days !== null && days <= 7) return `Vence em ${inDays(days)} (${end})`;
      return end ? `Válida até ${end}` : "Em dia";
    case "trial":
      if (days === 0) return "Trial termina hoje";
      if (days !== null && days <= 7) return `Trial termina em ${inDays(days)} (${end})`;
      return end ? `Trial até ${end}` : "Trial";
    case "unset":
      return "Assinatura não configurada";
    default:
      return SUBSCRIPTION_ACCESS_LABEL[row.kind];
  }
}

export type SubscriptionPaymentDTO = {
  id: string;
  paidOn: string;
  amountCents: number;
  method: string;
  periodStart: string;
  periodEnd: string;
  partial: boolean;
  note: string | null;
  voided: boolean;
  createdByName: string | null;
};

function fullDate(dateISO: string) {
  return format(parseISO(dateISO), "dd/MM/yyyy");
}

export function SystemSubscription({
  venueId,
  subscription,
  priceCents,
  payments,
  today,
}: {
  venueId: string;
  subscription: SubscriptionFields;
  priceCents: number | null;
  payments: SubscriptionPaymentDTO[];
  today: string;
}) {
  const [registering, setRegistering] = useState(false);
  const [editing, setEditing] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  const kind = subscriptionAccessKind(subscription, today);
  const plan = isSubscriptionPlan(subscription.subscriptionPlan) ? subscription.subscriptionPlan : null;
  const monthly = monthlyEquivalentCents(priceCents, plan);
  const valid = payments.filter((p) => !p.voided);
  const totalPaid = valid.reduce((n, p) => n + p.amountCents, 0);
  const lastValidId = valid[0]?.id ?? null;
  const canRegister = plan !== null && priceCents !== null;
  const situation = subscriptionSituation({
    kind,
    currentPeriodEnd: subscription.currentPeriodEnd,
    daysToEnd: subscription.currentPeriodEnd ? daysBetweenISO(today, subscription.currentPeriodEnd) : null,
  });

  function voidPayment(p: SubscriptionPaymentDTO) {
    if (!confirm(`Desfazer o pagamento de ${formatBRL(p.amountCents)} em ${fullDate(p.paidOn)}? O vencimento volta ao que era antes.`)) {
      return;
    }
    setError(null);
    setNotice(null);
    startTransition(async () => {
      const result = await systemVoidSubscriptionPaymentAction(p.id);
      if (!result.ok) setError(result.error);
      else setNotice(result.notice ?? "Pagamento desfeito.");
    });
  }

  return (
    <section className="space-y-4 border-t border-line pt-6">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h2 className="font-display text-xl font-bold text-ink">Assinatura</h2>
          <p className="text-sm text-muted">Só você vê isso. Cobrança e bloqueio automáticos ainda não estão ativos.</p>
        </div>
        <Badge tone={accessBadgeTone(kind)}>{SUBSCRIPTION_ACCESS_LABEL[kind]}</Badge>
      </div>

      <dl className="grid gap-px overflow-hidden rounded-2xl border border-line bg-line sm:grid-cols-2">
        <SummaryItem label="Situação" value={situation} strong={kind === "expired" || kind === "grace"} />
        <SummaryItem
          label="Plano e valor"
          value={
            kind === "trial" && priceCents === null
              ? "Trial · sem cobrança"
              : plan
              ? priceCents !== null
                ? `${SUBSCRIPTION_PLAN_LABEL[plan]} · ${formatBRL(priceCents)}${
                    plan !== "mensal" && monthly !== null ? ` (${formatBRL(monthly)}/mês)` : ""
                  }`
                : `${SUBSCRIPTION_PLAN_LABEL[plan]} · valor não definido`
              : "Sem plano"
          }
        />
        <SummaryItem
          label="Último pagamento"
          value={valid[0] ? `${fullDate(valid[0].paidOn)} · ${formatBRL(valid[0].amountCents)}` : "Nenhum ainda"}
        />
        <SummaryItem
          label="Total pago"
          value={`${formatBRL(totalPaid)} em ${valid.length} ${valid.length === 1 ? "pagamento" : "pagamentos"}`}
        />
      </dl>

      <div className="flex flex-wrap gap-2">
        <Button
          type="button"
          disabled={!canRegister || pending}
          onClick={() => {
            setNotice(null);
            setError(null);
            setRegistering(true);
          }}
        >
          Registrar pagamento
        </Button>
        <Button type="button" variant="secondary" onClick={() => setEditing((v) => !v)} aria-expanded={editing}>
          {editing ? "Fechar edição" : "Editar plano, valor e vencimento"}
        </Button>
      </div>
      {!canRegister && kind !== "trial" && (
        <p className="text-sm text-amber-800">
          Defina o plano e o valor em “Editar plano, valor e vencimento” para registrar pagamentos.
        </p>
      )}
      {notice && (
        <p className="rounded-xl bg-lime-soft px-3 py-2 text-sm text-turf" role="status">
          {notice}
        </p>
      )}
      {error && (
        <p className="rounded-xl bg-danger/10 px-3 py-2 text-sm text-danger" role="alert">
          {error}
        </p>
      )}

      {editing && (
        <EditSubscriptionForm
          venueId={venueId}
          subscription={subscription}
          priceCents={priceCents}
          today={today}
          onSaved={() => {
            setEditing(false);
            setNotice("Assinatura salva.");
          }}
        />
      )}

      <div className="space-y-2">
        <h3 className="font-display text-base font-bold text-ink">Histórico de pagamentos</h3>
        {payments.length === 0 ? (
          <p className="rounded-xl border border-dashed border-line px-4 py-6 text-center text-sm text-muted">
            Nenhum pagamento registrado.
          </p>
        ) : (
          <ul className="divide-y divide-line overflow-hidden rounded-2xl border border-line bg-white/80">
            {payments.map((p) => (
              <li key={p.id} className={`flex items-start gap-3 px-4 py-3 sm:px-5 ${p.voided ? "opacity-60" : ""}`}>
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <p className={`text-sm font-bold tabular-nums text-ink ${p.voided ? "line-through" : ""}`}>
                      {formatBRL(p.amountCents)}
                    </p>
                    <span className="text-sm text-muted">
                      {fullDate(p.paidOn)} · {subscriptionPaymentMethodLabel(p.method)}
                    </span>
                    {p.partial && <Badge tone="warning">Parcial</Badge>}
                    {p.voided && <Badge tone="muted">Desfeito</Badge>}
                  </div>
                  <p className="mt-0.5 text-xs text-muted">
                    {p.partial
                      ? "Não renovou a assinatura"
                      : `Cobre de ${fullDate(p.periodStart)} a ${fullDate(p.periodEnd)}`}
                    {p.createdByName ? ` · registrado por ${p.createdByName}` : ""}
                  </p>
                  {p.note && <p className="mt-0.5 text-xs text-ink">{p.note}</p>}
                </div>
                {p.id === lastValidId && (
                  <Button
                    type="button"
                    variant="ghost"
                    className="shrink-0 px-2.5 py-1.5 text-xs"
                    disabled={pending}
                    onClick={() => voidPayment(p)}
                  >
                    Desfazer
                  </Button>
                )}
              </li>
            ))}
          </ul>
        )}
      </div>

      {registering && plan && priceCents !== null && (
        <RegisterPaymentSheet
          venueId={venueId}
          plan={plan}
          priceCents={priceCents}
          currentPeriodEnd={subscription.currentPeriodEnd}
          today={today}
          onClose={() => setRegistering(false)}
          onSaved={(message) => {
            setRegistering(false);
            setNotice(message);
          }}
        />
      )}
    </section>
  );
}

function SummaryItem({ label, value, strong }: { label: string; value: string; strong?: boolean }) {
  return (
    <div className="bg-white/90 px-4 py-3">
      <dt className="text-xs font-semibold uppercase tracking-wide text-muted">{label}</dt>
      <dd className={`mt-0.5 text-sm tabular-nums ${strong ? "font-bold text-danger" : "font-medium text-ink"}`}>{value}</dd>
    </div>
  );
}

function RegisterPaymentSheet({
  venueId,
  plan,
  priceCents,
  currentPeriodEnd,
  today,
  onClose,
  onSaved,
}: {
  venueId: string;
  plan: (typeof SUBSCRIPTION_PLANS)[number];
  priceCents: number;
  currentPeriodEnd: string | null;
  today: string;
  onClose: () => void;
  onSaved: (message: string) => void;
}) {
  const [paidOn, setPaidOn] = useState(today);
  const [amount, setAmount] = useState(centsToInput(priceCents));
  const [error, setError] = useState<string | null>(null);
  const [needsConfirm, setNeedsConfirm] = useState(false);
  const [pending, startTransition] = useTransition();
  const formRef = useRef<HTMLFormElement>(null);

  const amountCents = parseBRLToCents(amount);
  const partial = typeof amountCents === "number" && amountCents < priceCents;
  const period = paidOn && paidOn <= today ? renewalPeriod({ currentPeriodEnd, plan, paidOn }) : null;

  function submit(form: HTMLFormElement, confirmPartial: boolean) {
    setError(null);
    const fd = new FormData(form);
    fd.set("venueId", venueId);
    if (confirmPartial) fd.set("confirmPartial", "true");
    startTransition(async () => {
      const result = await systemRegisterSubscriptionPaymentAction(fd);
      if (!result.ok) {
        setError(result.error);
        setNeedsConfirm("needsConfirm" in result && !!result.needsConfirm);
        return;
      }
      onSaved(
        result.partial || !result.periodEnd
          ? "Pagamento parcial registrado. A assinatura não renovou."
          : `Pagamento registrado. Assinatura válida até ${fullDate(result.periodEnd)}.`,
      );
    });
  }

  return (
    <Sheet title="Registrar pagamento" onClose={() => !pending && onClose()}>
      <form
        ref={formRef}
        className="space-y-3"
        onSubmit={(e) => {
          e.preventDefault();
          submit(e.currentTarget, false);
        }}
      >
        <div className="grid grid-cols-2 gap-2.5">
          <DateField
            label="Data do pagamento"
            name="paidOn"
            value={paidOn}
            today={today}
            maxDate={today}
            onChange={(d) => {
              setPaidOn(d);
              setNeedsConfirm(false);
            }}
          />
          <Input
            label="Valor (R$)"
            name="amount"
            inputMode="decimal"
            required
            value={amount}
            onChange={(e) => {
              setAmount(e.target.value);
              setNeedsConfirm(false);
            }}
          />
        </div>
        <Select label="Forma de pagamento" name="method" defaultValue="pix">
          {SUBSCRIPTION_PAYMENT_METHODS.map((m) => (
            <option key={m.value} value={m.value}>
              {m.label}
            </option>
          ))}
        </Select>
        <Textarea label="Observação (opcional)" name="note" maxLength={SUBSCRIPTION_NOTE_MAX} placeholder="Ex.: Pix do sócio" />

        <p className={`rounded-xl px-3 py-2 text-sm ${partial ? "bg-amber-50 text-amber-900" : "bg-lime-soft/60 text-ink"}`}>
          {partial
            ? `Valor menor que o combinado (${formatBRL(priceCents)}): fica como pagamento parcial e não renova.`
            : period
              ? `${SUBSCRIPTION_PLAN_LABEL[plan]}: renova de ${fullDate(period.periodStart)} a ${fullDate(period.periodEnd)}.`
              : "Escolha a data do pagamento."}
        </p>

        {error && (
          <p className="rounded-xl bg-danger/10 px-3 py-2 text-sm text-danger" role="alert">
            {error}
          </p>
        )}

        <div className="flex gap-2 pt-0.5">
          <Button type="button" variant="secondary" className="flex-1" onClick={onClose} disabled={pending}>
            Cancelar
          </Button>
          {needsConfirm ? (
            <Button
              type="button"
              className="flex-1"
              disabled={pending}
              onClick={() => {
                if (formRef.current) submit(formRef.current, true);
              }}
            >
              {pending ? "Salvando…" : "Registrar como parcial"}
            </Button>
          ) : (
            <Button type="submit" className="flex-1" disabled={pending}>
              {pending ? "Salvando…" : "Registrar"}
            </Button>
          )}
        </div>
      </form>
    </Sheet>
  );
}

function EditSubscriptionForm({
  venueId,
  subscription,
  priceCents,
  today,
  onSaved,
}: {
  venueId: string;
  subscription: SubscriptionFields;
  priceCents: number | null;
  today: string;
  onSaved: () => void;
}) {
  const [periodEnd, setPeriodEnd] = useState(subscription.currentPeriodEnd ?? today);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setError(null);
    const fd = new FormData(e.currentTarget);
    fd.set("venueId", venueId);
    startTransition(async () => {
      const result = await systemUpdateVenueSubscriptionAction(fd);
      if (!result.ok) setError(result.error);
      else onSaved();
    });
  }

  return (
    <form onSubmit={onSubmit} className="space-y-3 rounded-2xl border border-line bg-white/80 p-4 sm:p-5">
      <div className="grid gap-3 sm:grid-cols-2">
        <Select label="Plano" name="subscriptionPlan" defaultValue={subscription.subscriptionPlan ?? "mensal"}>
          {SUBSCRIPTION_PLANS.map((p) => (
            <option key={p} value={p}>
              {SUBSCRIPTION_PLAN_LABEL[p]}
            </option>
          ))}
        </Select>
        <Input
          label="Valor por cobrança (R$)"
          name="subscriptionPrice"
          inputMode="decimal"
          defaultValue={centsToInput(priceCents)}
          placeholder="Ex.: 150"
          hint="Valor de cada cobrança do plano. Anual de R$ 1.200 → 1200. No trial pode ficar em branco: arena em trial não conta no faturamento."
        />
        <Select label="Status" name="subscriptionStatus" defaultValue={subscription.subscriptionStatus ?? "trial"}>
          {SUBSCRIPTION_STATUSES.map((s) => (
            <option key={s} value={s}>
              {SUBSCRIPTION_STATUS_LABEL[s]}
            </option>
          ))}
        </Select>
        <DateField
          label="Válido até"
          name="currentPeriodEnd"
          value={periodEnd}
          today={today}
          onChange={setPeriodEnd}
        />
      </div>
      <p className="text-xs text-muted">
        Registrar um pagamento já renova o vencimento e ativa a assinatura; edite aqui só para acertos. Carência de{" "}
        {SUBSCRIPTION_GRACE_DAYS} dias após o vencimento.
      </p>
      {error && (
        <p className="text-sm text-danger" role="alert">
          {error}
        </p>
      )}
      <Button type="submit" disabled={pending} variant="secondary">
        {pending ? "Salvando…" : "Salvar assinatura"}
      </Button>
    </form>
  );
}
