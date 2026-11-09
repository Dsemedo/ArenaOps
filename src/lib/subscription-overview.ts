/** Números do painel /sistema a partir das arenas e dos pagamentos. Sem acesso a banco. */
import { daysBetweenISO } from "./class-billing";
import {
  monthlyEquivalentCents,
  subscriptionAccessKind,
  type SubscriptionAccessKind,
  type SubscriptionFields,
} from "./subscription";

/** Vence em até tantos dias: entra em "Precisa de atenção". */
export const ATTENTION_DAYS = 7;
const RENEWAL_WINDOW_DAYS = 30;
const MONTHS_IN_CHART = 12;

export type OverviewVenueInput = SubscriptionFields & {
  id: string;
  name: string;
  slug: string;
  phone?: string | null;
  subscriptionPriceCents: number | null;
};

export type OverviewPaymentInput = {
  venueId: string;
  paidOn: string;
  amountCents: number;
};

export type OverviewVenueRow = {
  id: string;
  name: string;
  slug: string;
  phone: string | null;
  plan: string | null;
  kind: SubscriptionAccessKind;
  currentPeriodEnd: string | null;
  priceCents: number | null;
  monthlyCents: number | null;
  daysToEnd: number | null;
  attention: boolean;
  lastPayment: { paidOn: string; amountCents: number } | null;
};

export type SubscriptionOverview = {
  mrrCents: number;
  payingCount: number;
  payingWithoutPrice: number;
  trialCount: number;
  receivedThisMonthCents: number;
  receivedLastMonthCents: number;
  receivedThisYearCents: number;
  renewals: { count: number; cents: number };
  overdue: { count: number; cents: number };
  months: { key: string; cents: number }[];
  rows: OverviewVenueRow[];
};

function monthKey(dateISO: string) {
  return dateISO.slice(0, 7);
}

function shiftMonth(key: string, delta: number) {
  const [y, m] = key.split("-").map(Number);
  const total = y * 12 + (m - 1) + delta;
  return `${Math.floor(total / 12)}-${String((total % 12) + 1).padStart(2, "0")}`;
}

const SEVERITY: Record<SubscriptionAccessKind, number> = {
  expired: 0,
  grace: 1,
  active: 3,
  trial: 3,
  unset: 4,
  suspended: 5,
  cancelled: 6,
};

export function buildSubscriptionOverview(
  venues: OverviewVenueInput[],
  payments: OverviewPaymentInput[],
  today: string,
): SubscriptionOverview {
  // `payments` em ordem de lançamento: no mesmo dia, vale o registrado por último.
  const lastByVenue = new Map<string, { paidOn: string; amountCents: number }>();
  for (const p of payments) {
    const prev = lastByVenue.get(p.venueId);
    if (!prev || p.paidOn >= prev.paidOn) lastByVenue.set(p.venueId, { paidOn: p.paidOn, amountCents: p.amountCents });
  }

  const rows: OverviewVenueRow[] = venues.map((v) => {
    const kind = subscriptionAccessKind(v, today);
    const daysToEnd = v.currentPeriodEnd ? daysBetweenISO(today, v.currentPeriodEnd) : null;
    const endingSoon = (kind === "active" || kind === "trial") && daysToEnd !== null && daysToEnd <= ATTENTION_DAYS;
    return {
      id: v.id,
      name: v.name,
      slug: v.slug,
      phone: v.phone ?? null,
      plan: v.subscriptionPlan,
      kind,
      currentPeriodEnd: v.currentPeriodEnd,
      priceCents: v.subscriptionPriceCents,
      monthlyCents: monthlyEquivalentCents(v.subscriptionPriceCents, v.subscriptionPlan),
      daysToEnd,
      attention: kind === "expired" || kind === "grace" || endingSoon,
      lastPayment: lastByVenue.get(v.id) ?? null,
    };
  });

  rows.sort((a, b) => {
    const sa = a.attention ? Math.min(SEVERITY[a.kind], 2) : SEVERITY[a.kind];
    const sb = b.attention ? Math.min(SEVERITY[b.kind], 2) : SEVERITY[b.kind];
    if (sa !== sb) return sa - sb;
    if (a.attention && b.attention) return (a.daysToEnd ?? 0) - (b.daysToEnd ?? 0);
    return a.name.localeCompare(b.name, "pt-BR");
  });

  const paying = rows.filter((r) => r.kind === "active" || r.kind === "grace");
  const overdueRows = rows.filter((r) => r.kind === "grace" || r.kind === "expired");
  // Trial não cobra: fim do trial é conversão, não renovação.
  const renewalRows = rows.filter(
    (r) => r.kind === "active" && r.daysToEnd !== null && r.daysToEnd >= 0 && r.daysToEnd <= RENEWAL_WINDOW_DAYS,
  );

  // Arena em trial (ex.: arena de teste) não conta no faturamento, nem com pagamento lançado.
  const trialVenues = new Set(venues.filter((v) => v.subscriptionStatus === "trial").map((v) => v.id));
  const thisMonth = monthKey(today);
  const lastMonth = shiftMonth(thisMonth, -1);
  const thisYear = today.slice(0, 4);
  const byMonth = new Map<string, number>();
  let receivedThisYearCents = 0;
  for (const p of payments) {
    if (trialVenues.has(p.venueId)) continue;
    const key = monthKey(p.paidOn);
    byMonth.set(key, (byMonth.get(key) ?? 0) + p.amountCents);
    if (p.paidOn.startsWith(thisYear)) receivedThisYearCents += p.amountCents;
  }

  const sum = (list: OverviewVenueRow[], pick: (r: OverviewVenueRow) => number | null) =>
    list.reduce((n, r) => n + (pick(r) ?? 0), 0);

  return {
    mrrCents: sum(paying, (r) => r.monthlyCents),
    payingCount: paying.length,
    payingWithoutPrice: paying.filter((r) => r.priceCents === null).length,
    trialCount: rows.filter((r) => r.kind === "trial").length,
    receivedThisMonthCents: byMonth.get(thisMonth) ?? 0,
    receivedLastMonthCents: byMonth.get(lastMonth) ?? 0,
    receivedThisYearCents,
    renewals: { count: renewalRows.length, cents: sum(renewalRows, (r) => r.priceCents) },
    overdue: { count: overdueRows.length, cents: sum(overdueRows, (r) => r.priceCents) },
    months: Array.from({ length: MONTHS_IN_CHART }, (_, i) => {
      const key = shiftMonth(thisMonth, i - (MONTHS_IN_CHART - 1));
      return { key, cents: byMonth.get(key) ?? 0 };
    }),
    rows,
  };
}
