"use client";

import { FormEvent, useMemo, useState, useTransition } from "react";
import {
  addClassStudentAction,
  registerClassPaymentAction,
  removeClassStudentAction,
  updateClassStudentAction,
  voidClassPaymentAction,
} from "@/lib/class-actions";
import {
  ENROLLMENT_PAYMENT_METHODS,
  PLAN_OPTIONS,
  STATUS_SEVERITY,
  STUDENT_PAYMENT_METHODS,
  billingMessage,
  isCourtesy,
  planLabel,
  studentPaymentMethodLabel,
  studentStatus,
  studentStatusLabel,
  type StudentStatus,
} from "@/lib/class-billing";
import { centsToInput, formatBRL } from "@/lib/money";
import { formatShortDate } from "@/lib/time";
import { whatsappHref } from "@/lib/whatsapp";
import { Badge, Button, Input, Select } from "./ui";
import { CustomerFields } from "./customer-fields";
import { DateField } from "./date-field";
import { WhatsAppIcon } from "./whatsapp-icon";

export type ClassPaymentDTO = {
  id: string;
  paidOn: string;
  amountCents: number;
  method: string;
  periodStart: string;
  periodEnd: string;
  partial: boolean;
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

function EnrollmentFields({ slug, initial, today }: { slug: string; initial?: BillingStudentDTO; today: string }) {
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

function RegisterPaymentForm({
  slug,
  student,
  today,
  onDone,
  onCancel,
}: {
  slug: string;
  student: BillingStudentDTO;
  today: string;
  onDone: (msg: string) => void;
  onCancel: () => void;
}) {
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [needsConfirm, setNeedsConfirm] = useState(false);
  const [paidOn, setPaidOn] = useState(today);

  function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const fd = new FormData(e.currentTarget);
    fd.set("studentId", student.id);
    if (needsConfirm) fd.set("confirmPartial", "true");
    setError(null);
    startTransition(async () => {
      const result = await registerClassPaymentAction(slug, fd);
      if (!result.ok) {
        setError(result.error);
        setNeedsConfirm("needsConfirm" in result && result.needsConfirm === true);
        return;
      }
      onDone(
        result.partial
          ? "Pagamento parcial registrado. O vencimento não mudou."
          : `Pagamento registrado. Próximo vencimento: ${formatShortDate(result.nextDueDate)}.`,
      );
    });
  }

  return (
    <form onSubmit={submit} className="mt-2 space-y-2 rounded-xl border border-turf/20 bg-lime-soft/30 p-3">
      <div className="grid grid-cols-2 gap-2">
        <DateField label="Pagou em" name="paidOn" value={paidOn} today={today} maxDate={today} onChange={setPaidOn} />
        <Input
          label="Valor (R$)"
          name="amount"
          inputMode="decimal"
          required
          defaultValue={centsToInput(student.priceCents)}
          onChange={() => setNeedsConfirm(false)}
        />
      </div>
      <div>
        <Select label="Forma" name="paymentMethod" defaultValue={student.paymentMethod ?? "pix"}>
          {STUDENT_PAYMENT_METHODS.map((m) => (
            <option key={m.value} value={m.value}>
              {m.label}
            </option>
          ))}
        </Select>
      </div>
      {error && (
        <p className={`rounded-lg px-2.5 py-2 text-sm ${needsConfirm ? "bg-amber-50 text-amber-950" : "bg-danger/10 text-danger"}`}>
          {error}
        </p>
      )}
      <div className="flex gap-2">
        <Button type="button" variant="secondary" className="flex-1" disabled={pending} onClick={onCancel}>
          Cancelar
        </Button>
        <Button type="submit" className="flex-1" disabled={pending}>
          {pending ? "Salvando…" : needsConfirm ? "Confirmar parcial" : "Registrar"}
        </Button>
      </div>
    </form>
  );
}

function PaymentHistory({
  slug,
  student,
  canVoid,
  onMessage,
}: {
  slug: string;
  student: BillingStudentDTO;
  canVoid: boolean;
  onMessage: (msg: string, isError?: boolean) => void;
}) {
  const [pending, startTransition] = useTransition();
  const [confirmVoid, setConfirmVoid] = useState(false);
  const latestActive = student.payments.find((p) => !p.voided);

  function runVoid(paymentId: string) {
    startTransition(async () => {
      const result = await voidClassPaymentAction(slug, paymentId);
      setConfirmVoid(false);
      if (!result.ok) onMessage(result.error, true);
      else onMessage(result.notice ?? "Pagamento desfeito.");
    });
  }

  if (student.payments.length === 0) {
    return <p className="text-xs text-muted">Nenhum pagamento registrado ainda.</p>;
  }
  return (
    <ul className="divide-y divide-line overflow-hidden rounded-xl border border-line bg-white/80">
      {student.payments.map((p) => (
        <li key={p.id} className={`px-3 py-2 text-sm ${p.voided ? "text-muted line-through" : "text-ink"}`}>
          <div className="flex items-center justify-between gap-2">
            <span className="font-semibold tabular-nums">{formatBRL(p.amountCents)}</span>
            <span className="text-xs text-muted">
              {formatShortDate(p.paidOn)} · {studentPaymentMethodLabel(p.method)}
            </span>
          </div>
          <p className="text-xs text-muted">
            {p.partial ? "Parcial (não avançou o vencimento)" : `Cobre ${formatShortDate(p.periodStart)} a ${formatShortDate(p.periodEnd)}`}
            {p.createdByName ? ` · por ${p.createdByName}` : ""}
            {p.voided ? " · desfeito" : ""}
          </p>
          {canVoid && latestActive?.id === p.id && (
            <div className="mt-1">
              {confirmVoid ? (
                <span className="flex items-center gap-2 text-xs">
                  Desfazer este pagamento?
                  <button type="button" className="font-semibold text-danger underline" disabled={pending} onClick={() => runVoid(p.id)}>
                    Sim, desfazer
                  </button>
                  <button type="button" className="font-semibold text-muted underline" disabled={pending} onClick={() => setConfirmVoid(false)}>
                    Não
                  </button>
                </span>
              ) : (
                <button type="button" className="text-xs font-semibold text-muted underline" onClick={() => setConfirmVoid(true)}>
                  Desfazer
                </button>
              )}
            </div>
          )}
        </li>
      ))}
    </ul>
  );
}

/**
 * Alunos de uma turma cobrada pela arena, do mais urgente ao em dia.
 * `canRegister`: dono e gerente. `canEdit`: só o dono (matricular, alterar, encerrar, desfazer).
 */
export function ClassBillingStudents({
  slug,
  classId,
  className,
  venueName,
  students,
  today,
  graceDays,
  canRegister,
  canEdit,
}: {
  slug: string;
  classId: string;
  className: string;
  venueName: string;
  students: BillingStudentDTO[];
  today: string;
  graceDays: number;
  canRegister: boolean;
  canEdit: boolean;
}) {
  const [openId, setOpenId] = useState<string | null>(null);
  const [mode, setMode] = useState<"pay" | "details" | "edit" | null>(null);
  const [adding, setAdding] = useState(false);
  const [message, setMessage] = useState<{ text: string; error?: boolean } | null>(null);
  const [pending, startTransition] = useTransition();
  // Último lançamento conhecido ao registrar: enquanto a lista não atualiza, não deixa registrar de novo.
  const [awaitingRefresh, setAwaitingRefresh] = useState<Record<string, string>>({});
  const list = useMemo(() => withStatus(students, today, graceDays), [students, today, graceDays]);
  const latestPaymentKey = (s: BillingStudentDTO) => s.payments[0]?.id ?? "none";

  function open(id: string, m: "pay" | "details" | "edit") {
    setMessage(null);
    if (openId === id && mode === m) {
      setOpenId(null);
      setMode(null);
      return;
    }
    setOpenId(id);
    setMode(m);
  }

  function close(text?: string, error?: boolean) {
    setOpenId(null);
    setMode(null);
    if (text) setMessage({ text, error });
  }

  function addStudent(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget;
    const fd = new FormData(form);
    fd.set("classId", classId);
    setMessage(null);
    startTransition(async () => {
      const result = await addClassStudentAction(slug, fd);
      if (!result.ok) {
        setMessage({ text: result.error, error: true });
        return;
      }
      form.reset();
      setAdding(false);
      setMessage({ text: "Aluno matriculado." });
    });
  }

  function saveStudent(e: FormEvent<HTMLFormElement>, studentId: string) {
    e.preventDefault();
    const fd = new FormData(e.currentTarget);
    fd.set("studentId", studentId);
    startTransition(async () => {
      const result = await updateClassStudentAction(slug, fd);
      if (!result.ok) setMessage({ text: result.error, error: true });
      else close("Matrícula atualizada.");
    });
  }

  function endStudent(studentId: string) {
    startTransition(async () => {
      const result = await removeClassStudentAction(slug, studentId);
      if (!result.ok) setMessage({ text: result.error, error: true });
      else close("Matrícula encerrada.");
    });
  }

  return (
    <div className="space-y-2">
      {message && (
        <p
          role="status"
          className={`rounded-xl px-3 py-2 text-sm ${message.error ? "bg-danger/10 text-danger" : "bg-lime-soft/60 text-turf-deep"}`}
        >
          {message.text}
        </p>
      )}

      {list.length === 0 ? (
        <p className="text-sm text-muted">Nenhum aluno matriculado ainda.</p>
      ) : (
        <ul className="divide-y divide-line overflow-hidden rounded-xl border border-line bg-white/80">
          {list.map((s) => {
            const amountLabel = s.priceCents !== null ? formatBRL(s.priceCents) : null;
            const charge =
              s.status === "late" || s.status === "blocked" || s.status === "due_soon"
                ? whatsappHref(
                    s.phone,
                    billingMessage({ studentName: s.name, className, venueName, status: s.status, nextDueDate: s.nextDueDate, amountLabel }),
                  )
                : null;
            return (
              <li key={s.id} className="px-3 py-2.5">
                <div className="flex flex-wrap items-center gap-1.5">
                  <p className="min-w-0 flex-1 truncate text-sm font-semibold text-ink">{s.name.trim() || "Sem nome"}</p>
                  <StudentStatusBadge status={s.status} nextDueDate={s.nextDueDate} today={today} />
                </div>
                <p className="mt-0.5 text-xs text-muted">
                  {s.status === "courtesy"
                    ? "Sem mensalidade"
                    : `${planLabel(s.planMonths)}${amountLabel ? ` · ${amountLabel}` : ""} · ${studentPaymentMethodLabel(s.paymentMethod)}`}
                  {s.phone.trim() ? ` · ${s.phone}` : ""}
                </p>
                {s.notes && <p className="mt-0.5 text-xs italic text-muted">{s.notes}</p>}
                {s.status === "blocked" && (
                  <p className="mt-1 text-xs font-semibold text-danger">Não deve continuar as aulas até regularizar.</p>
                )}
                <div className="mt-1.5 flex flex-wrap gap-1.5">
                  {canRegister && s.status !== "no_plan" && s.status !== "courtesy" && (
                    <Button
                      type="button"
                      variant={mode === "pay" && openId === s.id ? "primary" : "secondary"}
                      disabled={pending || awaitingRefresh[s.id] === latestPaymentKey(s)}
                      onClick={() => open(s.id, "pay")}
                    >
                      {awaitingRefresh[s.id] === latestPaymentKey(s) ? "Atualizando…" : "Registrar pagamento"}
                    </Button>
                  )}
                  <Button type="button" variant="ghost" disabled={pending} onClick={() => open(s.id, "details")}>
                    Histórico
                  </Button>
                  {canEdit && (
                    <Button type="button" variant="ghost" disabled={pending} onClick={() => open(s.id, "edit")}>
                      Editar
                    </Button>
                  )}
                  {charge && (
                    <a
                      href={charge}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1.5 rounded-xl px-3 py-2 text-sm font-semibold text-turf transition hover:bg-lime-soft/60"
                    >
                      <WhatsAppIcon className="h-4 w-4" />
                      Cobrar
                    </a>
                  )}
                </div>

                {openId === s.id && mode === "pay" && (
                  <RegisterPaymentForm
                    slug={slug}
                    student={s}
                    today={today}
                    onDone={(m) => {
                      setAwaitingRefresh((prev) => ({ ...prev, [s.id]: latestPaymentKey(s) }));
                      close(m);
                    }}
                    onCancel={() => close()}
                  />
                )}
                {openId === s.id && mode === "details" && (
                  <div className="mt-2">
                    <PaymentHistory slug={slug} student={s} canVoid={canEdit} onMessage={(m, err) => close(m, err)} />
                  </div>
                )}
                {openId === s.id && mode === "edit" && canEdit && (
                  <form onSubmit={(e) => saveStudent(e, s.id)} className="mt-2 space-y-2 rounded-xl border border-line bg-white p-3">
                    <EnrollmentFields slug={slug} initial={s} today={today} />
                    <div className="flex gap-2">
                      <Button type="button" variant="danger" disabled={pending} onClick={() => endStudent(s.id)}>
                        Encerrar matrícula
                      </Button>
                      <Button type="submit" className="flex-1" disabled={pending}>
                        {pending ? "Salvando…" : "Salvar"}
                      </Button>
                    </div>
                  </form>
                )}
              </li>
            );
          })}
        </ul>
      )}

      {canEdit &&
        (adding ? (
          <form onSubmit={addStudent} className="space-y-2 rounded-xl border border-line bg-white p-3">
            <p className="text-sm font-semibold text-ink">Matricular aluno</p>
            <EnrollmentFields slug={slug} today={today} />
            <div className="flex gap-2">
              <Button type="button" variant="secondary" className="flex-1" disabled={pending} onClick={() => setAdding(false)}>
                Cancelar
              </Button>
              <Button type="submit" className="flex-1" disabled={pending}>
                {pending ? "Salvando…" : "Matricular"}
              </Button>
            </div>
          </form>
        ) : (
          <Button type="button" variant="secondary" className="w-full" disabled={pending} onClick={() => setAdding(true)}>
            + Matricular aluno
          </Button>
        ))}
    </div>
  );
}
