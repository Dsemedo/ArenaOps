import { prisma } from "./db";
import type { ArenaNow } from "./time";
import { CLASS_MODALITY_LABEL, normalizeClassModality } from "./class-modality";
import {
  effectiveDueDate,
  isCourtesy,
  planLabel,
  studentStatus,
  studentStatusLabel,
  type StudentInstallmentRef,
  type StudentStatus,
} from "./class-billing";
import { performanceRange, type PerformancePeriod } from "./performance";

/** Semanas por mês, para levar as horas semanais de uma turma ao mês. */
const WEEKS_PER_MONTH = 52 / 12;
export const NO_COACH_LABEL = "Sem professor";

export type ClassReportStudent = {
  id: string;
  name: string;
  plan: string;
  priceCents: number | null;
  monthlyCents: number;
  nextDueDate: string | null;
  status: StudentStatus;
  statusLabel: string;
  receivedCents: number;
};

export type ClassReportClass = {
  id: string;
  name: string;
  modality: string;
  coachKey: string;
  coachName: string;
  active: boolean;
  receivedCents: number;
  payments: number;
  monthlyCents: number;
  students: number;
  lateCount: number;
  lateCents: number;
  /** Horas de aula por mês (aulas por semana × duração × 52/12); 0 para turma encerrada */
  hoursPerMonth: number;
  studentRows: ClassReportStudent[];
};

export type ClassReport = {
  start: string;
  end: string;
  /** Situação dos alunos e atrasos são de hoje, qualquer que seja o período */
  today: string;
  classes: ClassReportClass[];
};

type ClassRow = {
  id: string;
  name: string;
  modality: string;
  active: boolean;
  coachId: string | null;
  coachName: string | null;
  startMinute: number;
  endMinute: number;
  weekdays: number[];
  students: {
    id: string;
    name: string;
    planMonths: number | null;
    priceCents: number | null;
    paymentMethod: string | null;
    nextDueDate: string | null;
    installments?: StudentInstallmentRef[];
  }[];
};

/** Pagamento não desfeito; conta no período em que foi pago (como entrou no caixa). */
type PaymentRow = {
  classId: string;
  studentId: string;
  paidOn: string;
  amountCents: number;
};

export function monthlyValueCents(s: { planMonths: number | null; priceCents: number | null; paymentMethod: string | null }) {
  if (isCourtesy(s.paymentMethod) || !s.planMonths || !s.priceCents) return 0;
  return Math.round(s.priceCents / s.planMonths);
}

export function buildClassReport(input: {
  start: string;
  end: string;
  today: string;
  graceDays: number;
  classes: ClassRow[];
  coachNames: Map<string, string>;
  payments: PaymentRow[];
}): ClassReport {
  const { start, end, today, graceDays } = input;
  const byStudent = new Map<string, number>();
  const byClass = new Map<string, { cents: number; payments: number }>();
  for (const p of input.payments) {
    if (p.paidOn < start || p.paidOn > end) continue;
    byStudent.set(p.studentId, (byStudent.get(p.studentId) ?? 0) + p.amountCents);
    const entry = byClass.get(p.classId) ?? { cents: 0, payments: 0 };
    entry.cents += p.amountCents;
    entry.payments += 1;
    byClass.set(p.classId, entry);
  }

  const classes = input.classes
    .filter((c) => c.active || (byClass.get(c.id)?.cents ?? 0) > 0)
    .map((c) => {
      const studentRows = c.students
        .map((s) => {
          const status = studentStatus(s, today, graceDays);
          const effDue = effectiveDueDate(s);
          return {
            id: s.id,
            name: s.name,
            plan: isCourtesy(s.paymentMethod) ? "Cortesia" : planLabel(s.planMonths),
            priceCents: s.priceCents,
            monthlyCents: monthlyValueCents(s),
            nextDueDate: effDue ?? s.nextDueDate,
            status,
            statusLabel: studentStatusLabel(status, s.nextDueDate, today, {
              installmentDueOn: effDue !== s.nextDueDate ? effDue : null,
            }),
            receivedCents: byStudent.get(s.id) ?? 0,
          };
        })
        .sort((a, b) => b.monthlyCents - a.monthlyCents || a.name.localeCompare(b.name, "pt-BR"));
      const late = studentRows.filter((s) => s.status === "late" || s.status === "blocked");
      const coachName = (c.coachId && input.coachNames.get(c.coachId)) || c.coachName?.trim() || NO_COACH_LABEL;
      return {
        id: c.id,
        name: c.name,
        modality: CLASS_MODALITY_LABEL[normalizeClassModality(c.modality) ?? "outro"],
        coachKey: c.coachId ?? (c.coachName?.trim() ? `nome:${c.coachName.trim().toLowerCase()}` : "none"),
        coachName,
        active: c.active,
        receivedCents: byClass.get(c.id)?.cents ?? 0,
        payments: byClass.get(c.id)?.payments ?? 0,
        monthlyCents: studentRows.reduce((n, s) => n + s.monthlyCents, 0),
        students: studentRows.length,
        lateCount: late.length,
        lateCents: late.reduce((n, s) => n + (s.priceCents ?? 0), 0),
        hoursPerMonth: c.active ? ((c.endMinute - c.startMinute) / 60) * c.weekdays.length * WEEKS_PER_MONTH : 0,
        studentRows,
      };
    })
    .sort((a, b) => b.monthlyCents - a.monthlyCents || b.receivedCents - a.receivedCents);

  return { start, end, today, classes };
}

export async function getClassReport(
  venueId: string,
  period: PerformancePeriod,
  offset: number,
  now: ArenaNow,
): Promise<ClassReport> {
  const range = performanceRange(period, now.date, offset);
  const [venue, classes, coaches, payments] = await Promise.all([
    prisma.venue.findUnique({ where: { id: venueId }, select: { classGraceDays: true } }),
    prisma.classGroup.findMany({
      where: { venueId, billing: "venue" },
      select: {
        id: true,
        name: true,
        modality: true,
        active: true,
        coachId: true,
        coachName: true,
        startMinute: true,
        endMinute: true,
        weekdays: true,
        students: {
          where: { active: true },
          select: {
            id: true,
            name: true,
            planMonths: true,
            priceCents: true,
            paymentMethod: true,
            nextDueDate: true,
            installments: {
              where: { status: "expected" },
              select: { dueOn: true, status: true, periodStart: true, periodEnd: true },
            },
          },
        },
      },
    }),
    prisma.coach.findMany({ where: { venueId }, select: { id: true, name: true } }),
    prisma.classPayment.findMany({
      where: { venueId, voidedAt: null, paidOn: { gte: range.start, lte: range.end } },
      select: {
        studentId: true,
        paidOn: true,
        amountCents: true,
        student: { select: { classId: true } },
      },
    }),
  ]);

  return buildClassReport({
    start: range.start,
    end: range.end,
    today: now.date,
    graceDays: venue?.classGraceDays ?? 5,
    classes,
    coachNames: new Map(coaches.map((c) => [c.id, c.name])),
    payments: payments.map(({ student, ...p }) => ({ ...p, classId: student.classId })),
  });
}
