/** Mensalidades de turmas cobradas pela arena. Sem acesso a banco: usado no servidor e na tela. */

export const CLASS_BILLING_OPTIONS = [
  { value: "coach", label: "Professor", hint: "O professor aluga o horário e cuida dos alunos." },
  { value: "venue", label: "Arena", hint: "A arena cobra os alunos: plano, vencimento e atrasos." },
] as const;
export type ClassBilling = (typeof CLASS_BILLING_OPTIONS)[number]["value"];

export function isClassBilling(value: unknown): value is ClassBilling {
  return value === "coach" || value === "venue";
}

/** Valor do seletor de professor da turma para cadastrar um novo. */
export const NEW_COACH = "new";

export const PLAN_OPTIONS = [
  { months: 1, label: "Mensal" },
  { months: 3, label: "Trimestral" },
  { months: 6, label: "Semestral" },
  { months: 12, label: "Anual" },
] as const;
export type PlanMonths = (typeof PLAN_OPTIONS)[number]["months"];

export function isPlanMonths(value: unknown): value is PlanMonths {
  return PLAN_OPTIONS.some((p) => p.months === value);
}

export function planLabel(months: number | null | undefined): string {
  return PLAN_OPTIONS.find((p) => p.months === months)?.label ?? "Sem plano";
}

export const STUDENT_PAYMENT_METHODS = [
  { value: "pix", label: "Pix" },
  { value: "cash", label: "Dinheiro" },
  { value: "card", label: "Cartão" },
  { value: "card_recurring", label: "Cartão recorrente" },
  { value: "transfer", label: "Transferência" },
] as const;
export type StudentPaymentMethod = (typeof STUDENT_PAYMENT_METHODS)[number]["value"];

export function isStudentPaymentMethod(value: unknown): value is StudentPaymentMethod {
  return STUDENT_PAYMENT_METHODS.some((m) => m.value === value);
}

/** Matrícula sem mensalidade: sem plano, valor nem vencimento; nunca recebe pagamento. */
export const COURTESY_METHOD = "courtesy";

/** Formas da matrícula: as de pagamento mais a cortesia. */
export const ENROLLMENT_PAYMENT_METHODS = [
  ...STUDENT_PAYMENT_METHODS,
  { value: COURTESY_METHOD, label: "Cortesia" },
] as const;

export function isEnrollmentPaymentMethod(value: unknown): boolean {
  return ENROLLMENT_PAYMENT_METHODS.some((m) => m.value === value);
}

export function isCourtesy(paymentMethod: string | null | undefined): boolean {
  return paymentMethod === COURTESY_METHOD;
}

export function studentPaymentMethodLabel(value: string | null | undefined): string {
  return ENROLLMENT_PAYMENT_METHODS.find((m) => m.value === value)?.label ?? "Não informada";
}

export const CLASS_GRACE_DAYS_MAX = 30;
/** Aviso amarelo a partir de quantos dias antes do vencimento. */
export const DUE_SOON_DAYS = 3;

function parts(dateISO: string) {
  const [y, m, d] = dateISO.split("-").map(Number);
  return { y, m, d };
}

function iso(y: number, m: number, d: number) {
  return `${y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
}

function daysInMonth(y: number, m: number) {
  return new Date(Date.UTC(y, m, 0)).getUTCDate();
}

/** Dias de `from` até `to` (negativo se `to` já passou). */
export function daysBetweenISO(from: string, to: string): number {
  const a = parts(from);
  const b = parts(to);
  return Math.round((Date.UTC(b.y, b.m - 1, b.d) - Date.UTC(a.y, a.m - 1, a.d)) / 86_400_000);
}

export function dayOfISO(dateISO: string): number {
  return parts(dateISO).d;
}

/**
 * Soma meses mantendo o dia fixo do vencimento: dia 31 vira o último dia dos meses curtos,
 * sem "escorregar" (31/01 → 28/02 → 31/03).
 */
export function addMonthsOnDueDay(dateISO: string, months: number, dueDay: number): string {
  const { y, m } = parts(dateISO);
  const total = y * 12 + (m - 1) + months;
  const ty = Math.floor(total / 12);
  const tm = (total % 12) + 1;
  return iso(ty, tm, Math.min(dueDay, daysInMonth(ty, tm)));
}

/** Período que um pagamento completo cobre, começando no vencimento atual. */
export function coveredPeriod(nextDueDate: string, planMonths: number, dueDay: number) {
  return { periodStart: nextDueDate, periodEnd: addMonthsOnDueDay(nextDueDate, planMonths, dueDay) };
}

export const INSTALLMENT_STATUSES = ["expected", "received", "cancelled"] as const;
export type InstallmentStatus = (typeof INSTALLMENT_STATUSES)[number];

export function isInstallmentStatus(value: unknown): value is InstallmentStatus {
  return INSTALLMENT_STATUSES.some((s) => s === value);
}

/** Divide o valor do plano em N parcelas; o resto dos centavos vai na última. */
export function splitInstallmentAmounts(totalCents: number, count: number): number[] {
  if (!Number.isInteger(count) || count < 1) return [];
  if (count === 1) return [totalCents];
  const base = Math.floor(totalCents / count);
  const amounts = Array.from({ length: count }, () => base);
  amounts[count - 1] += totalCents - base * count;
  return amounts;
}

/**
 * Agenda de parcelas de um ciclo: cobertura [periodStart, periodEnd) e N vencimentos mensais.
 * Só faz sentido com count === planMonths (ex.: trimestral em 3×).
 */
export function buildInstallmentSchedule(input: {
  periodStart: string;
  planMonths: number;
  dueDay: number;
  priceCents: number;
  count: number;
}) {
  const periodEnd = addMonthsOnDueDay(input.periodStart, input.planMonths, input.dueDay);
  const amounts = splitInstallmentAmounts(input.priceCents, input.count);
  return {
    periodStart: input.periodStart,
    periodEnd,
    installments: amounts.map((amountCents, i) => ({
      sequence: i + 1,
      dueOn: addMonthsOnDueDay(input.periodStart, i, input.dueDay),
      amountCents,
    })),
  };
}

/** Plano com mais de 1 mês pode ser à vista (1) ou em N parcelas iguais aos meses. */
export function allowedInstallmentCounts(planMonths: number): number[] {
  if (planMonths <= 1) return [1];
  return [1, planMonths];
}

export const DISCOUNT_REASON_MAX = 120;
export const CANCEL_FEE_REASON_MAX = 120;

/** Parciais ainda valendo para o vencimento atual: somam com o próximo lançamento. */
export function partialCentsForDue(
  payments: { partial: boolean; voided: boolean; periodStart: string; amountCents: number; discountCents: number }[],
  nextDueDate: string,
): number {
  return payments
    .filter((p) => p.partial && !p.voided && p.periodStart === nextDueDate)
    .reduce((n, p) => n + p.amountCents + p.discountCents, 0);
}

/**
 * Pago + desconto deste lançamento, somados aos parciais do mesmo vencimento, fecham o plano?
 * O desconto só pode cobrir o que falta: não serve para "pagar a mais".
 */
export function settleClassPayment(input: {
  priceCents: number;
  previousCents: number;
  amountCents: number;
  discountCents: number;
}): { complete: boolean; missingCents: number; discountError: string | null } {
  const owedBefore = Math.max(0, input.priceCents - input.previousCents);
  const covered = input.previousCents + input.amountCents + input.discountCents;
  const discountError =
    input.discountCents > 0 && input.amountCents + input.discountCents > owedBefore
      ? "O desconto passa do que falta pagar"
      : null;
  return { complete: covered >= input.priceCents, missingCents: Math.max(0, input.priceCents - covered), discountError };
}

export type StudentStatus = "courtesy" | "no_plan" | "ok" | "due_soon" | "late" | "blocked";

export type StudentInstallmentRef = {
  dueOn: string;
  status: string;
  periodStart?: string;
  periodEnd?: string;
};

/** Data de vencimento efetiva para alerta: a parcela aberta mais antiga ou o fim da cobertura. */
export function effectiveDueDate(s: {
  nextDueDate: string | null;
  installments?: StudentInstallmentRef[] | null;
}): string | null {
  if (!s.nextDueDate) return null;
  const rows = s.installments ?? [];
  if (rows.length === 0) return s.nextDueDate;
  const forCycle = rows.filter((i) => !i.periodEnd || i.periodEnd === s.nextDueDate);
  const pool = forCycle.length > 0 ? forCycle : rows;
  const open = pool
    .filter((i) => i.status === "expected")
    .map((i) => i.dueOn)
    .sort();
  if (open.length > 0 && open[0] < s.nextDueDate) {
    return open[0];
  }
  return s.nextDueDate;
}

export function studentStatus(
  s: {
    planMonths: number | null;
    nextDueDate: string | null;
    paymentMethod: string | null;
    installments?: StudentInstallmentRef[] | null;
  },
  today: string,
  graceDays: number,
): StudentStatus {
  if (isCourtesy(s.paymentMethod)) return "courtesy";
  const due = effectiveDueDate(s);
  if (!s.planMonths || !due) return "no_plan";
  const untilDue = daysBetweenISO(today, due);
  if (untilDue > DUE_SOON_DAYS) return "ok";
  if (untilDue >= 0) return "due_soon";
  return -untilDue > graceDays ? "blocked" : "late";
}

/** Ordem para listar: quem precisa de atenção primeiro. */
export const STATUS_SEVERITY: Record<StudentStatus, number> = {
  blocked: 0,
  late: 1,
  due_soon: 2,
  ok: 3,
  no_plan: 4,
  courtesy: 5,
};

function shortDate(dateISO: string) {
  const { d, m } = parts(dateISO);
  return `${String(d).padStart(2, "0")}/${String(m).padStart(2, "0")}`;
}

export function studentStatusLabel(
  status: StudentStatus,
  nextDueDate: string | null,
  today: string,
  opts?: { coverageMode?: boolean; installmentDueOn?: string | null },
): string {
  if (status === "courtesy") return "Cortesia";
  const refDate = opts?.installmentDueOn ?? nextDueDate;
  if (status === "no_plan" || !refDate) return "Sem plano";
  const untilDue = daysBetweenISO(today, refDate);
  const coverage = opts?.coverageMode === true && !opts?.installmentDueOn;
  switch (status) {
    case "ok":
      return opts?.coverageMode && nextDueDate
        ? `Em dia · coberto até ${shortDate(nextDueDate)}`
        : `Em dia · vence ${shortDate(refDate)}`;
    case "due_soon":
      if (coverage) {
        return untilDue === 0
          ? "Cobertura acaba hoje"
          : `Cobertura acaba em ${untilDue} ${untilDue === 1 ? "dia" : "dias"} (${shortDate(refDate)})`;
      }
      return untilDue === 0 ? "Vence hoje" : `Vence em ${untilDue} ${untilDue === 1 ? "dia" : "dias"} (${shortDate(refDate)})`;
    case "late":
      return coverage ? `Cobertura encerrou em ${shortDate(refDate)}` : `Atrasado desde ${shortDate(refDate)}`;
    case "blocked":
      return coverage
        ? `Bloqueado · cobertura encerrou em ${shortDate(refDate)}`
        : `Bloqueado · não pagou desde ${shortDate(refDate)}`;
  }
}

export function billingMessage(input: {
  studentName: string;
  className: string;
  venueName: string;
  status: StudentStatus;
  nextDueDate: string | null;
  amountLabel: string | null;
}): string {
  const who = input.studentName.trim() ? `Olá ${input.studentName.trim()}!` : "Olá!";
  const value = input.amountLabel ? ` (${input.amountLabel})` : "";
  const due = input.nextDueDate ? shortDate(input.nextDueDate) : "";
  if (input.status === "late" || input.status === "blocked") {
    return `${who} Aqui é da ${input.venueName}. A mensalidade da turma ${input.className}${value} venceu em ${due} e ainda não consta como paga. Pode regularizar para continuar as aulas?`;
  }
  return `${who} Aqui é da ${input.venueName}. Lembrete: a mensalidade da turma ${input.className}${value} vence em ${due}.`;
}
