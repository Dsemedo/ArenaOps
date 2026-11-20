"use client";

import { useMemo, useState } from "react";
import {
  ENROLLMENT_PAYMENT_METHODS,
  PLAN_OPTIONS,
  STATUS_SEVERITY,
  allowedInstallmentCounts,
  isCourtesy,
  studentStatus,
  studentStatusLabel,
  type InstallmentStatus,
  type StudentStatus,
} from "@/lib/class-billing";
import { centsToInput } from "@/lib/money";
import { Badge, Input, Select } from "./ui";
import { CustomerFields } from "./customer-fields";
import { DateField } from "./date-field";

export type ClassPaymentDTO = {
  id: string;
  paidOn: string;
  amountCents: number;
  method: string;
  periodStart: string;
  periodEnd: string;
  partial: boolean;
  discountCents: number;
  discountReason: string | null;
  kind: string;
  voided: boolean;
  createdByName: string | null;
};

export type ClassInstallmentDTO = {
  id: string;
  sequence: number;
  dueOn: string;
  amountCents: number;
  status: InstallmentStatus;
  periodStart: string;
  periodEnd: string;
};

export type BillingStudentDTO = {
  id: string;
  name: string;
  phone: string;
  planMonths: number | null;
  priceCents: number | null;
  paymentMethod: string | null;
  nextDueDate: string | null;
  notes: string | null;
  payments: ClassPaymentDTO[];
  installments: ClassInstallmentDTO[];
};

/** Parcelas do ciclo atual (cobertura = nextDueDate) ou do ciclo mais recente. */
export function currentCycleInstallments(
  installments: ClassInstallmentDTO[] | undefined,
  nextDueDate: string | null,
): ClassInstallmentDTO[] {
  const rows = installments ?? [];
  if (rows.length === 0) return [];
  if (nextDueDate) {
    const forDue = rows.filter((i) => i.periodEnd === nextDueDate);
    if (forDue.length > 0) return forDue;
  }
  const latestStart = [...rows].sort((a, b) => b.periodStart.localeCompare(a.periodStart))[0]?.periodStart;
  return rows.filter((i) => i.periodStart === latestStart);
}

export function studentCoverageMode(s: Pick<BillingStudentDTO, "installments" | "nextDueDate">): boolean {
  return currentCycleInstallments(s.installments, s.nextDueDate).some((i) => i.status === "expected" || i.status === "received");
}

const STATUS_TONE: Record<StudentStatus, "default" | "lime" | "muted" | "danger" | "warning"> = {
  ok: "lime",
  due_soon: "warning",
  late: "warning",
  blocked: "danger",
  no_plan: "muted",
  courtesy: "default",
};

export function withStatus(students: BillingStudentDTO[], today: string, graceDays: number) {
  return students
    .map((s) => ({ ...s, status: studentStatus(s, today, graceDays) }))
    .sort((a, b) => STATUS_SEVERITY[a.status] - STATUS_SEVERITY[b.status] || a.name.localeCompare(b.name, "pt-BR"));
}

/** "2 bloqueados · 1 atrasado · 1 vence em breve" (texto vazio se todos em dia). */
export function billingSummary(students: BillingStudentDTO[], today: string, graceDays: number) {
  const count = { blocked: 0, late: 0, due_soon: 0 };
  for (const s of students) {
    const st = studentStatus(s, today, graceDays);
    if (st === "blocked" || st === "late" || st === "due_soon") count[st] += 1;
  }
  const text = [
    count.blocked && `${count.blocked} ${count.blocked === 1 ? "bloqueado" : "bloqueados"}`,
    count.late && `${count.late} ${count.late === 1 ? "atrasado" : "atrasados"}`,
    count.due_soon && `${count.due_soon} ${count.due_soon === 1 ? "vence em breve" : "vencem em breve"}`,
  ]
    .filter(Boolean)
    .join(" · ");
  return { text, urgent: count.blocked + count.late > 0 };
}

export function StudentStatusBadge({
  status,
  nextDueDate,
  today,
  coverageMode = false,
}: {
  status: StudentStatus;
  nextDueDate: string | null;
  today: string;
  coverageMode?: boolean;
}) {
  return <Badge tone={STATUS_TONE[status]}>{studentStatusLabel(status, nextDueDate, today, { coverageMode })}</Badge>;
}

export function EnrollmentFields({ slug, initial, today }: { slug: string; initial?: BillingStudentDTO; today: string }) {
  const cycle = useMemo(
    () => (initial ? currentCycleInstallments(initial.installments, initial.nextDueDate) : []),
    [initial],
  );
  const initialPlan = initial?.planMonths ?? 1;
  const initialCount = cycle.length > 1 ? cycle.length : 1;
  const hasOpenInCycle = cycle.some((i) => i.status === "expected");
  const initialDue =
    cycle.length > 1
      ? hasOpenInCycle
        ? cycle[0].periodStart
        : (initial?.nextDueDate ?? cycle[0].periodEnd ?? today)
      : (initial?.nextDueDate ?? today);

  const [method, setMethod] = useState(initial?.paymentMethod ?? "pix");
  const [planMonths, setPlanMonths] = useState(initialPlan);
  const [installmentCount, setInstallmentCount] = useState(initialCount);
  const [dueDate, setDueDate] = useState(initialDue);
  const courtesy = isCourtesy(method);
  const counts = allowedInstallmentCounts(planMonths);
  const showInstallments = !courtesy && planMonths > 1;

  return (
    <>
      <CustomerFields
        slug={slug}
        nameLabel="Nome do aluno"
        nameField="name"
        nameRequired
        defaultName={initial?.name}
        phoneLabel="WhatsApp (opcional)"
        phoneField="phone"
        defaultPhone={initial?.phone}
      />
      <Select
        label="Forma de pagamento"
        name="paymentMethod"
        value={method}
        onChange={(e) => setMethod(e.target.value)}
        hint={courtesy ? "Sem mensalidade: não vence, não aparece em cobranças nem no faturamento." : undefined}
      >
        {ENROLLMENT_PAYMENT_METHODS.map((m) => (
          <option key={m.value} value={m.value}>
            {m.label}
          </option>
        ))}
      </Select>
      {!courtesy && (
        <>
          <div className="grid grid-cols-2 gap-2">
            <Select
              label="Plano"
              name="planMonths"
              value={String(planMonths)}
              onChange={(e) => {
                const next = Number(e.target.value);
                setPlanMonths(next);
                const allowed = allowedInstallmentCounts(next);
                if (!allowed.includes(installmentCount)) setInstallmentCount(1);
              }}
            >
              {PLAN_OPTIONS.map((p) => (
                <option key={p.months} value={p.months}>
                  {p.label}
                </option>
              ))}
            </Select>
            <Input
              label="Valor do plano (R$)"
              name="price"
              inputMode="decimal"
              required
              defaultValue={initial ? centsToInput(initial.priceCents) : ""}
            />
          </div>
          {showInstallments && (
            <fieldset className="space-y-2 rounded-xl border border-line bg-sand/40 px-3 py-2.5">
              <legend className="px-1 text-[11px] font-semibold uppercase tracking-wide text-muted">Como o valor entra</legend>
              <input type="hidden" name="installmentCount" value={installmentCount} />
              {counts.map((n) => (
                <label key={n} className="flex cursor-pointer items-start gap-2 text-sm text-ink">
                  <input
                    type="radio"
                    className="mt-1"
                    checked={installmentCount === n}
                    onChange={() => setInstallmentCount(n)}
                  />
                  <span>
                    {n === 1
                      ? "À vista (valor total de uma vez)"
                      : `Em ${n}× no cartão (uma parcela por mês)`}
                  </span>
                </label>
              ))}
              {installmentCount > 1 && (
                <p className="text-xs text-muted">
                  O aluno fica coberto pelo plano; o caixa marca cada parcela quando cair.
                </p>
              )}
            </fieldset>
          )}
          {!showInstallments && <input type="hidden" name="installmentCount" value={1} />}
          <DateField
            label={
              installmentCount > 1
                ? "Início do ciclo"
                : initial?.nextDueDate
                  ? "Próximo vencimento"
                  : "Primeiro vencimento"
            }
            name="nextDueDate"
            value={dueDate}
            today={today}
            onChange={setDueDate}
            hint={
              installmentCount > 1
                ? "Data da 1ª parcela; a cobertura vai até o fim do plano."
                : initial?.nextDueDate
                  ? "Ajuste à mão se precisar."
                  : "Os próximos vencem no mesmo dia."
            }
          />
        </>
      )}
      <Input
        label="Observação (opcional)"
        name="notes"
        maxLength={200}
        placeholder="Ex.: 1x semana, plano família com Lia"
        defaultValue={initial?.notes ?? ""}
      />
    </>
  );
}
