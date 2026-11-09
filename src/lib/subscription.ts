import { addMonthsOnDueDay, dayOfISO } from "./class-billing";
import { addDaysISO, isISODate, nowInArenaTimeZone } from "./time";

export const SUBSCRIPTION_TRIAL_DAYS = 30;
/** Dias após o vencimento em que o painel ainda poderia funcionar (enforcement futuro). */
export const SUBSCRIPTION_GRACE_DAYS = 3;

export const SUBSCRIPTION_PLANS = ["mensal", "trimestral", "semestral", "anual"] as const;
export type SubscriptionPlan = (typeof SUBSCRIPTION_PLANS)[number];

export const SUBSCRIPTION_STATUSES = [
  "trial",
  "active",
  "past_due",
  "suspended",
  "cancelled",
] as const;
export type SubscriptionStatus = (typeof SUBSCRIPTION_STATUSES)[number];

export const SUBSCRIPTION_PLAN_LABEL: Record<SubscriptionPlan, string> = {
  mensal: "Mensal",
  trimestral: "Trimestral",
  semestral: "Semestral",
  anual: "Anual",
};

export const SUBSCRIPTION_PLAN_MONTHS: Record<SubscriptionPlan, number> = {
  mensal: 1,
  trimestral: 3,
  semestral: 6,
  anual: 12,
};

export const SUBSCRIPTION_PAYMENT_METHODS = [
  { value: "pix", label: "Pix" },
  { value: "transfer", label: "Transferência" },
  { value: "boleto", label: "Boleto" },
  { value: "card", label: "Cartão" },
  { value: "cash", label: "Dinheiro" },
] as const;
export type SubscriptionPaymentMethod = (typeof SUBSCRIPTION_PAYMENT_METHODS)[number]["value"];

export function isSubscriptionPaymentMethod(value: unknown): value is SubscriptionPaymentMethod {
  return SUBSCRIPTION_PAYMENT_METHODS.some((m) => m.value === value);
}

export function subscriptionPaymentMethodLabel(value: string | null | undefined): string {
  return SUBSCRIPTION_PAYMENT_METHODS.find((m) => m.value === value)?.label ?? "Não informada";
}

export const SUBSCRIPTION_NOTE_MAX = 200;

/** Valor por mês de um plano (ex.: anual de R$ 1.200 → R$ 100). */
export function monthlyEquivalentCents(priceCents: number | null, plan: string | null): number | null {
  if (priceCents == null || !isSubscriptionPlan(plan)) return null;
  return Math.round(priceCents / SUBSCRIPTION_PLAN_MONTHS[plan]);
}

/**
 * Período que um pagamento completo renova. Pago até o fim da carência, emenda no período atual
 * (a arena não perde dias); depois disso, recomeça na data do pagamento.
 */
export function renewalPeriod(input: {
  currentPeriodEnd: string | null;
  plan: SubscriptionPlan;
  paidOn: string;
}): { periodStart: string; periodEnd: string } {
  const end = input.currentPeriodEnd && isISODate(input.currentPeriodEnd) ? input.currentPeriodEnd : null;
  const continues = end !== null && input.paidOn <= addDaysISO(end, SUBSCRIPTION_GRACE_DAYS);
  const periodStart = continues ? addDaysISO(end, 1) : input.paidOn;
  const months = SUBSCRIPTION_PLAN_MONTHS[input.plan];
  const periodEnd = addDaysISO(addMonthsOnDueDay(periodStart, months, dayOfISO(periodStart)), -1);
  return { periodStart, periodEnd };
}

export const SUBSCRIPTION_STATUS_LABEL: Record<SubscriptionStatus, string> = {
  trial: "Trial",
  active: "Ativa",
  past_due: "Em atraso",
  suspended: "Suspensa",
  cancelled: "Cancelada",
};

/** Estado operacional derivado da data + status manual (só para o admin do sistema). */
export type SubscriptionAccessKind =
  | "unset"
  | "trial"
  | "active"
  | "grace"
  | "expired"
  | "suspended"
  | "cancelled";

export type SubscriptionFields = {
  subscriptionPlan: string | null;
  subscriptionStatus: string | null;
  currentPeriodEnd: string | null;
};

export function isSubscriptionPlan(value: unknown): value is SubscriptionPlan {
  return typeof value === "string" && (SUBSCRIPTION_PLANS as readonly string[]).includes(value);
}

export function isSubscriptionStatus(value: unknown): value is SubscriptionStatus {
  return typeof value === "string" && (SUBSCRIPTION_STATUSES as readonly string[]).includes(value);
}

/** Defaults ao criar arena: trial de 30 dias a partir de hoje (fuso da arena). */
export function trialSubscriptionDefaults(today = nowInArenaTimeZone().date): {
  subscriptionPlan: SubscriptionPlan;
  subscriptionStatus: SubscriptionStatus;
  currentPeriodEnd: string;
} {
  return {
    subscriptionPlan: "mensal",
    subscriptionStatus: "trial",
    currentPeriodEnd: addDaysISO(today, SUBSCRIPTION_TRIAL_DAYS),
  };
}

export function subscriptionAccessKind(
  fields: SubscriptionFields,
  today = nowInArenaTimeZone().date,
): SubscriptionAccessKind {
  const status = isSubscriptionStatus(fields.subscriptionStatus) ? fields.subscriptionStatus : null;
  const end = fields.currentPeriodEnd && isISODate(fields.currentPeriodEnd) ? fields.currentPeriodEnd : null;

  if (status === "suspended") return "suspended";
  if (status === "cancelled") return "cancelled";
  if (!status && !end && !fields.subscriptionPlan) return "unset";
  if (!end) {
    if (status === "trial") return "trial";
    if (status === "past_due") return "expired";
    if (status === "active") return "active";
    return "unset";
  }

  if (today <= end) {
    return status === "trial" ? "trial" : "active";
  }

  const graceEnd = addDaysISO(end, SUBSCRIPTION_GRACE_DAYS);
  if (today <= graceEnd) return "grace";
  return "expired";
}

export const SUBSCRIPTION_ACCESS_LABEL: Record<SubscriptionAccessKind, string> = {
  unset: "Não configurada",
  trial: "Trial",
  active: "Em dia",
  grace: "Em carência",
  expired: "Vencida",
  suspended: "Suspensa",
  cancelled: "Cancelada",
};

/** Tom visual do chip na lista /sistema. */
export function subscriptionAccessTone(
  kind: SubscriptionAccessKind,
): "neutral" | "ok" | "warn" | "danger" {
  switch (kind) {
    case "trial":
    case "active":
      return "ok";
    case "grace":
      return "warn";
    case "expired":
    case "suspended":
    case "cancelled":
      return "danger";
    default:
      return "neutral";
  }
}
