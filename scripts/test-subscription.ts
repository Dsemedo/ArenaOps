/**
 * Regras da assinatura ArenaOps: período renovado por pagamento e números do painel /sistema.
 * Só funções puras, sem banco. Rodar: npx tsx scripts/test-subscription.ts
 */
import { monthlyEquivalentCents, renewalPeriod } from "../src/lib/subscription";
import { buildSubscriptionOverview } from "../src/lib/subscription-overview";

let passed = 0;
let failed = 0;

function eq(name: string, actual: unknown, expected: unknown) {
  if (JSON.stringify(actual) === JSON.stringify(expected)) {
    passed += 1;
    console.log(`  ✓ ${name}`);
  } else {
    failed += 1;
    console.error(`  ✗ ${name}\n    esperado: ${JSON.stringify(expected)}\n    recebido: ${JSON.stringify(actual)}`);
  }
}

console.log("\n== renovação ==");
eq(
  "mensal pago antes do vencimento emenda no período atual",
  renewalPeriod({ currentPeriodEnd: "2026-11-30", plan: "mensal", paidOn: "2026-11-28" }),
  { periodStart: "2026-12-01", periodEnd: "2026-12-31" },
);
eq(
  "fevereiro curto não escorrega",
  renewalPeriod({ currentPeriodEnd: "2026-01-31", plan: "mensal", paidOn: "2026-01-30" }),
  { periodStart: "2026-02-01", periodEnd: "2026-02-28" },
);
eq(
  "pago dentro da carência não perde dias",
  renewalPeriod({ currentPeriodEnd: "2026-11-05", plan: "mensal", paidOn: "2026-11-08" }),
  { periodStart: "2026-11-06", periodEnd: "2026-12-05" },
);
eq(
  "pago depois da carência recomeça na data do pagamento",
  renewalPeriod({ currentPeriodEnd: "2026-11-01", plan: "mensal", paidOn: "2026-11-09" }),
  { periodStart: "2026-11-09", periodEnd: "2026-12-08" },
);
eq(
  "anual cobre 12 meses",
  renewalPeriod({ currentPeriodEnd: "2026-03-14", plan: "anual", paidOn: "2026-03-10" }),
  { periodStart: "2026-03-15", periodEnd: "2027-03-14" },
);
eq(
  "sem vencimento começa no pagamento",
  renewalPeriod({ currentPeriodEnd: null, plan: "trimestral", paidOn: "2026-11-09" }),
  { periodStart: "2026-11-09", periodEnd: "2027-02-08" },
);
eq(
  "pago no trial começa depois do trial",
  renewalPeriod({ currentPeriodEnd: "2026-11-20", plan: "mensal", paidOn: "2026-11-10" }),
  { periodStart: "2026-11-21", periodEnd: "2026-12-20" },
);

console.log("\n== valor por mês ==");
eq("anual de R$ 1.200 = R$ 100/mês", monthlyEquivalentCents(120000, "anual"), 10000);
eq("semestral de R$ 900 = R$ 150/mês", monthlyEquivalentCents(90000, "semestral"), 15000);
eq("sem valor = null", monthlyEquivalentCents(null, "mensal"), null);
eq("plano inválido = null", monthlyEquivalentCents(15000, "x"), null);

console.log("\n== painel ==");
const today = "2026-11-09";
const venue = (id: string, plan: string, status: string, end: string | null, price: number | null) => ({
  id,
  name: id,
  slug: id,
  subscriptionPlan: plan,
  subscriptionStatus: status,
  currentPeriodEnd: end,
  subscriptionPriceCents: price,
});
const overview = buildSubscriptionOverview(
  [
    venue("em-dia", "mensal", "active", "2026-11-30", 15000),
    venue("anual", "anual", "active", "2027-05-01", 120000),
    venue("carencia", "mensal", "active", "2026-11-07", 20000),
    venue("vencida", "mensal", "active", "2026-10-20", 18000),
    venue("trial", "mensal", "trial", "2026-11-12", 15000),
    venue("sem-valor", "mensal", "active", "2026-12-20", null),
    venue("cancelada", "mensal", "cancelled", "2026-12-01", 15000),
  ],
  [
    { venueId: "em-dia", paidOn: "2026-11-01", amountCents: 15000 },
    { venueId: "em-dia", paidOn: "2026-10-01", amountCents: 15000 },
    { venueId: "anual", paidOn: "2026-05-01", amountCents: 120000 },
    { venueId: "vencida", paidOn: "2025-12-10", amountCents: 18000 },
    { venueId: "trial", paidOn: "2026-11-05", amountCents: 9900 },
  ],
  today,
);
eq("receita recorrente = em dia + anual/12 + carência", overview.mrrCents, 15000 + 10000 + 20000);
eq("pagantes incluem carência e sem valor", overview.payingCount, 4);
eq("pagante sem valor é sinalizado", overview.payingWithoutPrice, 1);
eq("trial contado à parte", overview.trialCount, 1);
eq("recebido no mês (pagamento de arena em trial não conta)", overview.receivedThisMonthCents, 15000);
eq("recebido no mês anterior", overview.receivedLastMonthCents, 15000);
eq("recebido no ano não conta 2025", overview.receivedThisYearCents, 15000 + 15000 + 120000);
eq("atraso = carência + vencida", overview.overdue, { count: 2, cents: 38000 });
eq("renovações em 30 dias: só em dia (trial não renova; sem-valor vence em 41 dias)", overview.renewals, { count: 1, cents: 15000 });
eq("gráfico não conta pagamento de arena em trial", overview.months[11].cents, 15000);
eq("gráfico tem 12 meses terminando no atual", [overview.months.length, overview.months[11].key], [12, "2026-11"]);
eq("vencida aparece primeiro", overview.rows[0].id, "vencida");
eq("cancelada aparece por último", overview.rows[overview.rows.length - 1].id, "cancelada");
eq(
  "atenção: vencida, carência e trial terminando",
  overview.rows.filter((r) => r.attention).map((r) => r.id),
  ["vencida", "carencia", "trial"],
);
eq("último pagamento da arena", overview.rows.find((r) => r.id === "em-dia")?.lastPayment, {
  paidOn: "2026-11-01",
  amountCents: 15000,
});
eq(
  "mesmo dia: vale o lançado por último",
  buildSubscriptionOverview(
    [venue("x", "mensal", "active", "2026-12-09", 14900)],
    [
      { venueId: "x", paidOn: "2026-11-09", amountCents: 10000 },
      { venueId: "x", paidOn: "2026-11-09", amountCents: 14900 },
    ],
    today,
  ).rows[0].lastPayment,
  { paidOn: "2026-11-09", amountCents: 14900 },
);

console.log(`\n${passed} ok, ${failed} falha(s)`);
if (failed > 0) process.exit(1);
