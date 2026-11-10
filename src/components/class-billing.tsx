"use client";

import { useState } from "react";
import {
  ENROLLMENT_PAYMENT_METHODS,
  PLAN_OPTIONS,
  STATUS_SEVERITY,
  isCourtesy,
  studentStatus,
  studentStatusLabel,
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
  voided: boolean;
  createdByName: string | null;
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
};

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

export function StudentStatusBadge({ status, nextDueDate, today }: { status: StudentStatus; nextDueDate: string | null; today: string }) {
  return <Badge tone={STATUS_TONE[status]}>{studentStatusLabel(status, nextDueDate, today)}</Badge>;
}

export function EnrollmentFields({ slug, initial, today }: { slug: string; initial?: BillingStudentDTO; today: string }) {
  const [method, setMethod] = useState(initial?.paymentMethod ?? "pix");
  const [dueDate, setDueDate] = useState(initial?.nextDueDate ?? today);
  const courtesy = isCourtesy(method);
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
            <Select label="Plano" name="planMonths" defaultValue={String(initial?.planMonths ?? 1)}>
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
          <DateField
            label={initial?.nextDueDate ? "Próximo vencimento" : "Primeiro vencimento"}
            name="nextDueDate"
            value={dueDate}
            today={today}
            onChange={setDueDate}
            hint={initial?.nextDueDate ? "Ajuste à mão se precisar." : "Os próximos vencem no mesmo dia."}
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
