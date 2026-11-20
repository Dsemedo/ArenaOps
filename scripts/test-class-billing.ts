/**
 * Regras da matrícula de turma cobrada pela arena (cortesia, observação, situação do aluno).
 * Só funções puras, sem banco. Rodar: npx tsx scripts/test-class-billing.ts
 */
import {
  buildInstallmentSchedule,
  effectiveDueDate,
  partialCentsForDue,
  settleClassPayment,
  splitInstallmentAmounts,
  studentPaymentMethodLabel,
  studentStatus,
  studentStatusLabel,
} from "../src/lib/class-billing";
import { classEnrollmentSchema, classPaymentSchema } from "../src/lib/validators";
import { buildPerformance } from "../src/lib/performance";
import { buildClassReport, monthlyValueCents } from "../src/lib/class-report";
import { csvCell, toCsv } from "../src/lib/csv";
import { searchTerm } from "../src/lib/customer-search";
import { bookingPayState } from "../src/lib/booking-payment";
import { todayISO } from "../src/lib/time";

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

function enroll(input: Record<string, unknown>) {
  const r = classEnrollmentSchema.safeParse({ name: "Lia Barcelos", ...input });
  return r.success ? "ok" : r.error.errors[0]?.message;
}

console.log("\n== matrícula ==");
eq("pagante completo", enroll({ planMonths: "1", paymentMethod: "pix", nextDueDate: "2026-11-16" }), "ok");
eq("pagante sem plano", enroll({ paymentMethod: "pix", nextDueDate: "2026-11-16" }), "Escolha o plano");
eq("pagante sem vencimento", enroll({ planMonths: "1", paymentMethod: "card" }), "Data de vencimento inválida");
eq("cortesia sem plano nem vencimento", enroll({ paymentMethod: "courtesy" }), "ok");
eq("forma desconhecida", enroll({ planMonths: "1", paymentMethod: "boleto", nextDueDate: "2026-11-16" }), "Escolha a forma de pagamento");
eq(
  "observação acima de 200 caracteres",
  enroll({ paymentMethod: "courtesy", notes: "x".repeat(201) }),
  "Observação: até 200 caracteres",
);
eq(
  "observação aparada",
  classEnrollmentSchema.parse({ name: "Ana", paymentMethod: "courtesy", notes: "  1x semana  " }).notes,
  "1x semana",
);

console.log("\n== pagamento ==");
const pay = (method: string) =>
  classPaymentSchema.safeParse({ studentId: "s1", paidOn: "2026-11-10", paymentMethod: method }).success;
eq("pagamento por Pix aceito", pay("pix"), true);
eq("pagamento como cortesia recusado", pay("courtesy"), false);

console.log("\n== situação ==");
const today = "2026-11-10";
eq("cortesia nunca atrasa", studentStatus({ planMonths: null, nextDueDate: null, paymentMethod: "courtesy" }, today, 5), "courtesy");
eq(
  "cortesia ignora vencimento antigo",
  studentStatus({ planMonths: 1, nextDueDate: "2026-10-01", paymentMethod: "courtesy" }, today, 5),
  "courtesy",
);
eq("sem plano continua sem plano", studentStatus({ planMonths: null, nextDueDate: null, paymentMethod: null }, today, 5), "no_plan");
eq("pagante vencido há 10 dias bloqueado", studentStatus({ planMonths: 1, nextDueDate: "2026-10-31", paymentMethod: "pix" }, today, 5), "blocked");
eq("rótulo da cortesia", studentPaymentMethodLabel("courtesy"), "Cortesia");

console.log("\n== desempenho com mensalidades ==");
const field = { id: "f1", name: "Quadra 1", active: true, sortOrder: 0, category: "areia", hourlyPriceCents: 10000 };
const booking = (date: string, extra: Record<string, unknown> = {}) => ({
  fieldId: "f1",
  date,
  startMinute: 1080,
  endMinute: 1140,
  status: "confirmed",
  source: "panel",
  recurrence: "none",
  seriesId: null,
  eventId: null,
  priceCents: 8000,
  notRealizedAt: null,
  responsibleName: "Cliente",
  customerPhone: "",
  ...extra,
});
const fee = (paidOn: string, amountCents: number) => ({ paidOn, amountCents, fieldId: "f1" });
const perf = buildPerformance({
  period: "month",
  offset: 0,
  now: { date: "2026-11-10", minute: 600 },
  openHour: 6,
  closeHour: 23,
  fields: [field],
  bookings: [
    booking("2026-11-03"),
    booking("2026-11-05", { recurrence: "class", priceCents: null, venueClass: true }),
    booking("2026-10-06"),
  ],
  series: [],
  classFees: [
    fee("2026-11-02", 35000),
    fee("2026-11-10", 102000),
    fee("2026-11-04", 24000),
    fee("2026-10-04", 26000),
  ],
});
eq("mensalidades de novembro somadas", perf.current.classFeesCents, 161000);
eq("mensalidades de outubro no período anterior", perf.previous.classFeesCents, 26000);
eq("aula de turma da arena não conta como reserva", perf.current.bookings, 1);
eq("aula de turma da arena não estima valor pelo campo", perf.current.revenueCents, 8000);
eq("aula de turma da arena ocupa o espaço", perf.current.bookedMinutes, 120);
eq("até ontem: só mensalidades pagas antes de hoje", perf.toDate?.current.classFeesCents, 59000);
eq("até ontem no mês anterior", perf.toDate?.previous.classFeesCents, 26000);
eq("gráfico do dia 02/11 com a mensalidade", perf.daily.find((d) => d.date === "2026-11-02")?.revenueCents, 35000);
eq("resumo das mensalidades", perf.classFees, { totalCents: 161000, payments: 3 });
const semTurma = buildPerformance({
  period: "month",
  offset: 0,
  now: { date: "2026-11-10", minute: 600 },
  openHour: 6,
  closeHour: 23,
  fields: [field],
  bookings: [booking("2026-11-03")],
  series: [],
});
eq("arena sem turma da arena não mostra mensalidades", semTurma.classFees, null);
eq("arena sem turma da arena: faturamento igual", semTurma.current.revenueCents, 8000);

console.log("\n== relatório de turmas ==");
eq("valor mensal do trimestral", monthlyValueCents({ planMonths: 3, priceCents: 102000, paymentMethod: "card" }), 34000);
eq("valor mensal da cortesia", monthlyValueCents({ planMonths: null, priceCents: null, paymentMethod: "courtesy" }), 0);

const student = (id: string, extra: Record<string, unknown> = {}) => ({
  id,
  name: `Aluno ${id}`,
  planMonths: 1,
  priceCents: 35000,
  paymentMethod: "pix",
  nextDueDate: "2026-12-01",
  ...extra,
});
const turma = (id: string, extra: Record<string, unknown> = {}) => ({
  id,
  name: `Turma ${id}`,
  modality: "beach_tenis",
  active: true,
  coachId: "k1",
  coachName: "Mateus",
  startMinute: 1080,
  endMinute: 1140,
  weekdays: [1, 3],
  students: [student(`${id}a`), student(`${id}b`, { nextDueDate: "2026-10-31" })],
  ...extra,
});
const report = buildClassReport({
  start: "2026-11-01",
  end: "2026-11-30",
  today: "2026-11-10",
  graceDays: 5,
  classes: [
    turma("c1"),
    turma("c2", { coachId: null, coachName: null, modality: "volei" }),
    turma("c3", { active: false, students: [] }),
    turma("c4", { active: false, students: [] }),
  ],
  coachNames: new Map([["k1", "Mateus Silva"]]),
  payments: [
    { classId: "c1", studentId: "c1a", paidOn: "2026-11-02", amountCents: 35000 },
    { classId: "c1", studentId: "c1b", paidOn: "2026-10-28", amountCents: 102000 },
    { classId: "c3", studentId: "x", paidOn: "2026-11-05", amountCents: 20000 },
  ],
});
eq("turma encerrada sem recebimento sai", report.classes.map((c) => c.id).sort(), ["c1", "c2", "c3"]);
const c1 = report.classes.find((c) => c.id === "c1")!;
eq("nome do professor vem do cadastro", c1.coachName, "Mateus Silva");
eq("turma sem professor", report.classes.find((c) => c.id === "c2")?.coachName, "Sem professor");
eq("recebido da turma só conta pagamento do período", c1.receivedCents, 35000);
eq("valor mensal da turma", c1.monthlyCents, 70000);
eq("atrasados da turma", [c1.lateCount, c1.lateCents], [1, 35000]);
eq("horas por mês (2 aulas de 1h por semana)", Math.round(c1.hoursPerMonth * 10) / 10, 8.7);
eq("turma encerrada com recebimento: sem horas", report.classes.find((c) => c.id === "c3")?.hoursPerMonth, 0);

console.log("\n== CSV ==");
eq("texto entre aspas", csvCell('Turma "A"'), '"Turma ""A"""');
eq("fórmula neutralizada", csvCell("=HYPERLINK(\"x\")"), '"\'=HYPERLINK(""x"")"');
eq("começo com @ neutralizado", csvCell("@SUM(1)"), '"\'@SUM(1)"');
eq("número com vírgula", csvCell(1234.5), "1234,5");
eq("arquivo com BOM e ponto e vírgula", toCsv([["a", 1]]), '\uFEFF"a";1\r\n');

console.log("\n== sugestão de cliente ==");
eq("dono: 2 letras buscam por nome", searchTerm("An", true), { kind: "name", value: "an" });
eq("gerente: 2 letras não buscam", searchTerm("An", false), null);
eq("gerente: 3 letras buscam", searchTerm("Ana", false), { kind: "name", value: "ana" });
eq("nome sem acento", searchTerm("  José  Henrique ", true), { kind: "name", value: "jose henrique" });
eq("dono: 2 dígitos buscam por telefone", searchTerm("(62", true), { kind: "phone", value: "62" });
eq("gerente: 3 dígitos não buscam", searchTerm("629", false), null);
eq("gerente: 4 dígitos buscam", searchTerm("6299", false), { kind: "phone", value: "6299" });
eq("telefone colado com +55", searchTerm("+55 62 99999-0000", true), { kind: "phone", value: "62999990000" });
eq("nome com número continua nome", searchTerm("Mesa 3", true), { kind: "name", value: "mesa 3" });

console.log("\n== desconto e parciais ==");
const settle = (previousCents: number, amountCents: number, discountCents = 0) =>
  settleClassPayment({ priceCents: 26000, previousCents, amountCents, discountCents });
eq("valor cheio fecha", settle(0, 26000), { complete: true, missingCents: 0, discountError: null });
eq("valor menor fica parcial", settle(0, 21000), { complete: false, missingCents: 5000, discountError: null });
eq("pago + desconto fecham o plano", settle(0, 21000, 5000), { complete: true, missingCents: 0, discountError: null });
eq("desconto menor que a diferença continua parcial", settle(0, 21000, 3000), { complete: false, missingCents: 2000, discountError: null });
eq("desconto além do que falta é recusado", settle(0, 26000, 5000).discountError, "O desconto passa do que falta pagar");
eq("dois parciais somam e fecham", settle(13000, 13000), { complete: true, missingCents: 0, discountError: null });
eq("parcial + desconto fecham", settle(13000, 10000, 3000), { complete: true, missingCents: 0, discountError: null });
eq("desconto além do restante após parcial é recusado", settle(13000, 13000, 1000).discountError, "O desconto passa do que falta pagar");
eq("pagar a mais sem desconto continua aceito", settle(0, 30000), { complete: true, missingCents: 0, discountError: null });

const pays = [
  { partial: true, voided: false, periodStart: "2026-11-10", amountCents: 10000, discountCents: 0 },
  { partial: true, voided: false, periodStart: "2026-11-10", amountCents: 5000, discountCents: 2000 },
  { partial: true, voided: true, periodStart: "2026-11-10", amountCents: 9000, discountCents: 0 },
  { partial: true, voided: false, periodStart: "2026-10-10", amountCents: 7000, discountCents: 0 },
  { partial: false, voided: false, periodStart: "2026-11-10", amountCents: 26000, discountCents: 0 },
];
eq("parciais do vencimento atual somam pago + desconto", partialCentsForDue(pays, "2026-11-10"), 17000);
eq("parcial desfeito ou de outro vencimento não conta", partialCentsForDue(pays, "2026-10-10"), 7000);

const payWith = (reason: unknown) =>
  classPaymentSchema.safeParse({ studentId: "s1", paidOn: "2026-11-10", paymentMethod: "pix", discountReason: reason });
eq("motivo aparado", payWith("  chuva  ").success && payWith("  chuva  ").data?.discountReason, "chuva");
eq("motivo acima do limite recusado", payWith("x".repeat(121)).success, false);
eq("sem motivo vira vazio", payWith(undefined).success && payWith(undefined).data?.discountReason, "");

console.log("\n== parcelamento ==");
eq("divide 795 em 3", splitInstallmentAmounts(79500, 3), [26500, 26500, 26500]);
eq("resto na última", splitInstallmentAmounts(10000, 3), [3333, 3333, 3334]);
eq(
  "agenda trimestral",
  buildInstallmentSchedule({
    periodStart: "2026-09-02",
    planMonths: 3,
    dueDay: 2,
    priceCents: 79500,
    count: 3,
  }),
  {
    periodStart: "2026-09-02",
    periodEnd: "2026-12-02",
    installments: [
      { sequence: 1, dueOn: "2026-09-02", amountCents: 26500 },
      { sequence: 2, dueOn: "2026-10-02", amountCents: 26500 },
      { sequence: 3, dueOn: "2026-11-02", amountCents: 26500 },
    ],
  },
);
eq(
  "matrícula 3x aceita",
  classEnrollmentSchema.safeParse({
    name: "Ana",
    planMonths: "3",
    paymentMethod: "card",
    nextDueDate: "2026-09-02",
    installmentCount: "3",
  }).success,
  true,
);
eq(
  "matrícula 2x no trimestral recusada",
  classEnrollmentSchema.safeParse({
    name: "Ana",
    planMonths: "3",
    paymentMethod: "card",
    nextDueDate: "2026-09-02",
    installmentCount: "2",
  }).success,
  false,
);
eq(
  "rótulo com cobertura",
  studentStatusLabel("ok", "2026-12-02", "2026-10-01", { coverageMode: true }),
  "Em dia · coberto até 02/12",
);
const parceladoComParcelaVencida = {
  planMonths: 3,
  nextDueDate: "2026-12-02",
  paymentMethod: "pix",
  installments: [
    { sequence: 1, dueOn: "2026-09-02", amountCents: 26500, status: "received" },
    { sequence: 2, dueOn: "2026-10-02", amountCents: 26500, status: "expected" },
    { sequence: 3, dueOn: "2026-11-02", amountCents: 26500, status: "expected" },
  ],
};
eq("effectiveDueDate pega primeira parcela em aberto", effectiveDueDate(parceladoComParcelaVencida), "2026-10-02");
eq("parcelado com 2ª parcela vencida há >5 dias fica bloqueado", studentStatus(parceladoComParcelaVencida, "2026-10-10", 5), "blocked");
eq("parcelado com 2ª parcela vencida há 2 dias fica atrasado", studentStatus(parceladoComParcelaVencida, "2026-10-04", 5), "late");

console.log("\n== fuso e pagamento online ==");
eq(
  "todayISO às 21:30 BRT (00:30 UTC do dia seguinte) mantém a data da arena",
  todayISO(new Date("2026-11-18T00:30:00Z")),
  "2026-11-17",
);
eq(
  "reserva awaiting_payment futura continua aguardando pagamento",
  bookingPayState(
    {
      date: "2026-11-18",
      startMinute: 1200,
      paymentStatus: "awaiting_payment",
      notRealized: false,
      chargedElsewhere: false,
    },
    { date: "2026-11-18", minute: 1100 },
    "2026-11-01",
  ),
  "awaiting_online",
);
eq(
  "reserva awaiting_payment cujo horário já começou vira a receber (due)",
  bookingPayState(
    {
      date: "2026-11-18",
      startMinute: 1200,
      paymentStatus: "awaiting_payment",
      notRealized: false,
      chargedElsewhere: false,
    },
    { date: "2026-11-18", minute: 1205 },
    "2026-11-01",
  ),
  "due",
);

console.log(`\n${passed} ok, ${failed} falha(s)`);
if (failed > 0) process.exit(1);

