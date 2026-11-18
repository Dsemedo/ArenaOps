"use client";

import { useMemo, useRef, useState, useTransition, type FormEvent, type ReactNode } from "react";
import {
  CANCEL_FEE_REASON_MAX,
  DISCOUNT_REASON_MAX,
  STUDENT_PAYMENT_METHODS,
  addMonthsOnDueDay,
  billingMessage,
  dayOfISO,
  daysBetweenISO,
  effectiveDueDate,
  partialCentsForDue,
  planLabel,
  settleClassPayment,
  studentPaymentMethodLabel,
  type StudentStatus,
} from "@/lib/class-billing";
import {
  addClassStudentAction,
  registerClassPaymentAction,
  removeClassStudentAction,
  updateClassStudentAction,
  voidClassPaymentAction,
} from "@/lib/class-actions";
import { centsToInput, formatBRL, parseBRLToCents } from "@/lib/money";
import { formatShortDate } from "@/lib/time";
import { whatsappHref } from "@/lib/whatsapp";
import { Button, Input, Select } from "./ui";
import { DateField } from "./date-field";
import { WhatsAppIcon } from "./whatsapp-icon";
import {
  EnrollmentFields,
  currentCycleInstallments,
  studentCoverageMode,
  withStatus,
  type BillingStudentDTO,
} from "./class-billing";

type Fail = {
  ok: false;
  error: string;
  needsConfirm?: boolean;
  needsInstallmentSettlement?: boolean;
  openInstallments?: { id: string; sequence: number; dueOn: string; amountCents: number }[];
};

/** Ações da tela; no painel, as server actions da turma. */
export type ClassStudentActions = {
  registerPayment: (
    fd: FormData,
  ) => Promise<{ ok: true; partial: boolean; nextDueDate: string; installment?: boolean } | Fail>;
  voidPayment: (paymentId: string) => Promise<{ ok: true; notice?: string } | Fail>;
  updateStudent: (fd: FormData) => Promise<{ ok: true } | Fail>;
  endStudent: (studentId: string, fd?: FormData) => Promise<{ ok: true } | Fail>;
  addStudent: (fd: FormData) => Promise<{ ok: true } | Fail>;
};

/** Ações reais de uma turma (as permissões são conferidas no servidor). */
export function classStudentActions(slug: string, classId: string): ClassStudentActions {
  return {
    registerPayment: (fd) => registerClassPaymentAction(slug, fd),
    voidPayment: (paymentId) => voidClassPaymentAction(slug, paymentId),
    updateStudent: (fd) => updateClassStudentAction(slug, fd),
    endStudent: (studentId, fd) => removeClassStudentAction(slug, studentId, fd),
    addStudent: (fd) => {
      fd.set("classId", classId);
      return addClassStudentAction(slug, fd);
    },
  };
}

type Screen =
  | { kind: "list" }
  | { kind: "student"; id: string }
  | { kind: "edit"; id: string }
  | { kind: "add" };

type Row = BillingStudentDTO & { status: StudentStatus };

const ATTENTION: StudentStatus[] = ["blocked", "late", "due_soon"];

/* ───────── Formatação ───────── */

function money(cents: number) {
  return formatBRL(cents).replace(/,00$/, "");
}

function fullDate(dateISO: string) {
  return dateISO.split("-").reverse().join("/");
}

function days(n: number) {
  return n === 1 ? "1 dia" : `${n} dias`;
}

const GENERIC_WORDS = new Set(["do", "da", "de", "dos", "das", "e"]);

function initials(name: string) {
  const words = name.trim().split(/\s+/).filter((w) => w && !GENERIC_WORDS.has(w.toLowerCase()));
  if (words.length === 0) return "?";
  if (words.length === 1) return words[0].slice(0, 2).toUpperCase();
  return (words[0][0] + words[words.length - 1][0]).toUpperCase();
}

const CHIP: Record<StudentStatus, { label: string; className: string }> = {
  blocked: { label: "Bloqueado", className: "bg-danger/10 text-danger" },
  late: { label: "Atrasado", className: "bg-amber-100 text-amber-900" },
  due_soon: { label: "Vence em breve", className: "bg-amber-50 text-amber-800" },
  ok: { label: "Em dia", className: "bg-lime-soft text-turf-deep" },
  no_plan: { label: "Sem plano", className: "bg-line/80 text-muted" },
  courtesy: { label: "Cortesia", className: "bg-turf/10 text-turf" },
};

const AVATAR: Record<StudentStatus, string> = {
  blocked: "bg-danger/10 text-danger",
  late: "bg-amber-100 text-amber-900",
  due_soon: "bg-amber-50 text-amber-800",
  ok: "bg-turf/10 text-turf",
  no_plan: "bg-line text-muted",
  courtesy: "bg-turf/10 text-turf",
};

function StatusChip({ status }: { status: StudentStatus }) {
  // "Vence em breve" já está no texto da linha e no vencimento da ficha.
  if (status === "due_soon") return null;
  const chip = CHIP[status];
  return (
    <span className={`inline-flex shrink-0 items-center rounded-full px-2 py-0.5 text-[11px] font-semibold ${chip.className}`}>
      {chip.label}
    </span>
  );
}

function Avatar({ name, status, size = "md" }: { name: string; status: StudentStatus; size?: "md" | "lg" }) {
  return (
    <span
      aria-hidden
      className={`flex shrink-0 items-center justify-center rounded-full font-bold ${AVATAR[status]} ${
        size === "lg" ? "h-12 w-12 text-base" : "h-9 w-9 text-xs"
      }`}
    >
      {initials(name)}
    </span>
  );
}

/** Linha de baixo na lista: o fato que importa para cada situação. */
function rowDetail(s: Row, today: string): string {
  const plan = `${planLabel(s.planMonths)}${s.priceCents !== null ? ` · ${money(s.priceCents)}` : ""}`;
  const coverage = studentCoverageMode(s);
  if (s.status === "courtesy") return "Sem mensalidade";
  const effDue = effectiveDueDate(s);
  if (s.status === "no_plan" || !s.nextDueDate || !effDue) return "Matrícula sem plano";
  const d = daysBetweenISO(today, effDue);
  const value = s.priceCents !== null ? ` · ${money(s.priceCents)}` : "";
  const open = currentCycleInstallments(s.installments, s.nextDueDate).filter((i) => i.status === "expected");
  const hasOpenInstallmentDue = effDue !== s.nextDueDate;
  switch (s.status) {
    case "blocked":
    case "late":
      return coverage && !hasOpenInstallmentDue
        ? `Cobertura encerrou em ${formatShortDate(s.nextDueDate)}${value}`
        : `Sem pagar desde ${formatShortDate(effDue)}${value}`;
    case "due_soon":
      if (coverage && !hasOpenInstallmentDue) {
        return d === 0
          ? `Cobertura acaba hoje${value}`
          : `Cobertura acaba em ${days(d)} · ${formatShortDate(s.nextDueDate)}${value}`;
      }
      return d === 0 ? `Vence hoje${value}` : `Vence em ${days(d)} · ${formatShortDate(effDue)}${value}`;
    default:
      if (coverage && open.length > 0) {
        return `${plan} · ${open.length} ${open.length === 1 ? "parcela" : "parcelas"} a receber`;
      }
      return coverage
        ? `${plan} · coberto até ${formatShortDate(s.nextDueDate)}`
        : `${plan} · vence ${formatShortDate(s.nextDueDate)}`;
  }
}

function chargeHref(s: Row, className: string, venueName: string) {
  if (!ATTENTION.includes(s.status) || !s.phone.trim()) return null;
  const effDue = effectiveDueDate(s) ?? s.nextDueDate;
  const openFirst = currentCycleInstallments(s.installments, s.nextDueDate).find((i) => i.status === "expected");
  const amountCents = openFirst ? openFirst.amountCents : s.priceCents;
  return whatsappHref(
    s.phone,
    billingMessage({
      studentName: s.name,
      className,
      venueName,
      status: s.status,
      nextDueDate: effDue,
      amountLabel: amountCents !== null ? formatBRL(amountCents) : null,
    }),
  );
}

/* ───────── Tela ───────── */

/**
 * Alunos de uma turma cobrada pela arena: lista → ficha do aluno → editar.
 * `canRegister`: dono e gerente. `canEdit`: só o dono (matricular, alterar, encerrar, desfazer).
 */
export function ClassStudents({
  slug,
  className,
  venueName,
  students,
  today,
  graceDays,
  canRegister,
  canEdit,
  actions,
}: {
  slug: string;
  className: string;
  venueName: string;
  students: BillingStudentDTO[];
  today: string;
  graceDays: number;
  canRegister: boolean;
  canEdit: boolean;
  actions: ClassStudentActions;
}) {
  const rootRef = useRef<HTMLDivElement>(null);
  const [screen, setScreen] = useState<Screen>({ kind: "list" });
  const [message, setMessage] = useState<{ text: string; error?: boolean } | null>(null);
  const rows = useMemo(() => withStatus(students, today, graceDays), [students, today, graceDays]);

  function go(next: Screen, text?: string, error?: boolean) {
    setScreen(next);
    setMessage(text ? { text, error } : null);
    rootRef.current?.scrollIntoView({ block: "nearest" });
  }

  const current = screen.kind === "student" || screen.kind === "edit" ? rows.find((r) => r.id === screen.id) : undefined;

  return (
    <div ref={rootRef} className="space-y-4">
      {message && (
        <p
          role="status"
          className={`rounded-xl px-3 py-2 text-sm font-medium ${
            message.error ? "bg-danger/10 text-danger" : "bg-lime-soft/70 text-turf-deep"
          }`}
        >
          {message.text}
        </p>
      )}

      {screen.kind === "list" && (
        <StudentList
          rows={rows}
          today={today}
          className={className}
          venueName={venueName}
          canEdit={canEdit}
          onOpen={(id) => go({ kind: "student", id })}
          onAdd={() => go({ kind: "add" })}
        />
      )}

      {screen.kind === "student" && current && (
        <StudentProfile
          student={current}
          today={today}
          className={className}
          venueName={venueName}
          canRegister={canRegister}
          canEdit={canEdit}
          actions={actions}
          onBack={() => go({ kind: "list" })}
          onEdit={() => go({ kind: "edit", id: current.id })}
          onMessage={(text, error) => setMessage({ text, error })}
        />
      )}

      {screen.kind === "edit" && current && canEdit && (
        <EditEnrollment
          slug={slug}
          student={current}
          today={today}
          actions={actions}
          onBack={() => go({ kind: "student", id: current.id })}
          onSaved={() => go({ kind: "student", id: current.id }, "Matrícula atualizada.")}
          onEnded={() => go({ kind: "list" }, `Matrícula de ${current.name.trim() || "aluno"} encerrada.`)}
        />
      )}

      {screen.kind === "add" && canEdit && (
        <AddStudent
          slug={slug}
          today={today}
          actions={actions}
          onBack={() => go({ kind: "list" })}
          onAdded={() => go({ kind: "list" }, "Aluno matriculado.")}
        />
      )}

      {(screen.kind === "student" || screen.kind === "edit") && !current && (
        <div className="space-y-3">
          <BackButton label="Alunos" onClick={() => go({ kind: "list" })} />
          <p className="text-sm text-muted">Este aluno não está mais na turma.</p>
        </div>
      )}
    </div>
  );
}

function BackButton({ label, onClick }: { label: string; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="-ml-1 inline-flex items-center gap-1 rounded-lg px-1 py-1 text-sm font-semibold text-turf transition hover:bg-lime-soft/60"
    >
      <span aria-hidden>←</span> {label}
    </button>
  );
}

function SectionTitle({ children, count }: { children: ReactNode; count: number }) {
  return (
    <p className="px-1 text-[11px] font-bold uppercase tracking-wider text-muted">
      {children} <span className="tabular-nums text-muted/70">· {count}</span>
    </p>
  );
}

/* ───────── Lista ───────── */

function StudentList({
  rows,
  today,
  className,
  venueName,
  canEdit,
  onOpen,
  onAdd,
}: {
  rows: Row[];
  today: string;
  className: string;
  venueName: string;
  canEdit: boolean;
  onOpen: (id: string) => void;
  onAdd: () => void;
}) {
  const attention = rows.filter((r) => ATTENTION.includes(r.status));
  const ok = rows.filter((r) => r.status === "ok");
  const others = rows.filter((r) => r.status === "courtesy" || r.status === "no_plan");
  const monthly = rows.reduce(
    (n, r) =>
      r.status !== "courtesy" && r.priceCents !== null && r.planMonths ? n + Math.round(r.priceCents / r.planMonths) : n,
    0,
  );
  const blocked = rows.filter((r) => r.status === "blocked").length;
  const late = rows.filter((r) => r.status === "late").length;

  const group = (title: string, list: Row[]) =>
    list.length > 0 && (
      <section className="space-y-1.5">
        <SectionTitle count={list.length}>{title}</SectionTitle>
        <ul className="divide-y divide-line overflow-hidden rounded-2xl border border-line bg-white">
          {list.map((s) => {
            const charge = chargeHref(s, className, venueName);
            return (
              <li key={s.id} className="flex items-center">
                <button
                  type="button"
                  onClick={() => onOpen(s.id)}
                  className="flex min-w-0 flex-1 items-center gap-3 px-3 py-3 text-left transition hover:bg-sand/70"
                >
                  <Avatar name={s.name} status={s.status} />
                  <span className="min-w-0 flex-1">
                    <span className="flex items-center gap-2">
                      <span className="truncate text-sm font-semibold text-ink">{s.name.trim() || "Sem nome"}</span>
                      {ATTENTION.includes(s.status) && <StatusChip status={s.status} />}
                    </span>
                    <span
                      className={`mt-0.5 block truncate text-xs ${
                        s.status === "blocked" ? "font-medium text-danger" : "text-muted"
                      }`}
                    >
                      {rowDetail(s, today)}
                    </span>
                  </span>
                  {!charge && (
                    <span aria-hidden className="text-lg leading-none text-muted/60">
                      ›
                    </span>
                  )}
                </button>
                {charge && (
                  <a
                    href={charge}
                    target="_blank"
                    rel="noopener noreferrer"
                    aria-label={`Cobrar ${s.name} no WhatsApp`}
                    title="Cobrar no WhatsApp"
                    className="mr-2 flex h-10 w-10 shrink-0 items-center justify-center rounded-full border border-turf/20 bg-lime-soft/50 text-turf transition hover:bg-lime-soft"
                  >
                    <WhatsAppIcon className="h-[18px] w-[18px]" />
                  </a>
                )}
              </li>
            );
          })}
        </ul>
      </section>
    );

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5 px-1">
        <p className="text-sm font-semibold text-ink">
          {rows.length} {rows.length === 1 ? "aluno" : "alunos"}
          {monthly > 0 && <span className="font-normal text-muted"> · {money(monthly)}/mês</span>}
        </p>
        {(blocked > 0 || late > 0) && (
          <p className="text-sm font-semibold text-danger">
            ·{" "}
            {[blocked && `${blocked} ${blocked === 1 ? "bloqueado" : "bloqueados"}`, late && `${late} ${late === 1 ? "atrasado" : "atrasados"}`]
              .filter(Boolean)
              .join(" · ")}
          </p>
        )}
      </div>

      {rows.length === 0 ? (
        <p className="rounded-2xl border border-dashed border-line bg-white/60 px-4 py-8 text-center text-sm text-muted">
          Nenhum aluno matriculado ainda.
        </p>
      ) : (
        <>
          {group("Precisam de atenção", attention)}
          {group("Em dia", ok)}
          {group("Sem mensalidade", others)}
        </>
      )}

      {canEdit && (
        <Button type="button" variant="secondary" className="w-full" onClick={onAdd}>
          + Matricular aluno
        </Button>
      )}
    </div>
  );
}

/* ───────── Ficha do aluno ───────── */

function StudentProfile({
  student: s,
  today,
  className,
  venueName,
  canRegister,
  canEdit,
  actions,
  onBack,
  onEdit,
  onMessage,
}: {
  student: Row;
  today: string;
  className: string;
  venueName: string;
  canRegister: boolean;
  canEdit: boolean;
  actions: ClassStudentActions;
  onBack: () => void;
  onEdit: () => void;
  onMessage: (text: string, error?: boolean) => void;
}) {
  const [paying, setPaying] = useState(false);
  // Até a lista trazer o lançamento novo, não deixa registrar de novo.
  const [awaitingAfter, setAwaitingAfter] = useState<string | null>(null);
  const latestKey = s.payments[0]?.id ?? "none";
  const awaiting = awaitingAfter !== null && awaitingAfter === latestKey;
  const charge = chargeHref(s, className, venueName);
  const chat = s.phone.trim() ? whatsappHref(s.phone) : null;
  const billable = s.status !== "courtesy" && s.status !== "no_plan";
  const untilDue = s.nextDueDate ? daysBetweenISO(today, s.nextDueDate) : null;
  const coverage = studentCoverageMode(s);
  const cycle = currentCycleInstallments(s.installments, s.nextDueDate).sort((a, b) => a.sequence - b.sequence);
  const nextInstallment = cycle.find((i) => i.status === "expected");
  const receivedCents = cycle.filter((i) => i.status === "received").reduce((n, i) => n + i.amountCents, 0);
  const plannedCents = cycle.reduce((n, i) => n + i.amountCents, 0);
  const dueLabel =
    s.status === "blocked" || s.status === "late"
      ? coverage
        ? "Cobertura encerrou"
        : "Venceu em"
      : coverage
        ? "Coberto até"
        : "Próximo vencimento";
  const formLabel = nextInstallment ? "Registrar parcela" : "Registrar pagamento";

  return (
    <div className="space-y-4">
      <BackButton label="Alunos" onClick={onBack} />

      <div className="flex items-center gap-3">
        <Avatar name={s.name} status={s.status} size="lg" />
        <div className="min-w-0 flex-1">
          <h3 className="truncate font-display text-xl font-bold leading-tight text-ink">{s.name.trim() || "Sem nome"}</h3>
          <div className="mt-1 flex flex-wrap items-center gap-2">
            <StatusChip status={s.status} />
            {s.phone.trim() && (
              <span className="text-xs text-muted">
                {s.phone}
                {chat && (
                  <>
                    {" · "}
                    <a href={chat} target="_blank" rel="noopener noreferrer" className="font-semibold text-turf hover:underline">
                      WhatsApp
                    </a>
                  </>
                )}
              </span>
            )}
          </div>
        </div>
      </div>

      <dl className="grid grid-cols-2 overflow-hidden rounded-2xl border border-line bg-white">
        <Fact label="Plano" value={s.status === "courtesy" ? "Cortesia" : planLabel(s.planMonths)} />
        <Fact label="Valor" value={s.priceCents !== null && s.status !== "courtesy" ? money(s.priceCents) : "—"} left />
        <Fact
          label="Forma"
          value={
            coverage && cycle.length > 1
              ? `${studentPaymentMethodLabel(s.paymentMethod)} · ${cycle.length}×`
              : studentPaymentMethodLabel(s.paymentMethod)
          }
          top
        />
        <Fact
          label={dueLabel}
          value={s.nextDueDate && billable ? fullDate(s.nextDueDate) : "—"}
          hint={
            untilDue === null || !billable
              ? undefined
              : untilDue < 0
                ? `há ${days(-untilDue)}`
                : untilDue === 0
                  ? "hoje"
                  : `em ${days(untilDue)}`
          }
          danger={s.status === "blocked"}
          top
          left
        />
      </dl>
      {s.notes && <p className="-mt-2 px-1 text-xs text-muted">{s.notes}</p>}

      {cycle.length > 0 && (
        <section className="space-y-1.5 rounded-2xl border border-line bg-white p-4">
          <h4 className="text-sm font-bold text-ink">Parcelas deste plano</h4>
          <ul className="divide-y divide-line">
            {cycle.map((i) => {
              const late = i.status === "expected" && i.dueOn < today;
              return (
                <li key={i.id} className="flex items-baseline justify-between gap-2 py-2 text-sm">
                  <span className="text-ink">
                    {i.sequence}ª · {formatShortDate(i.dueOn)}
                  </span>
                  <span
                    className={
                      i.status === "received"
                        ? "font-semibold text-turf"
                        : i.status === "cancelled"
                          ? "font-semibold text-muted"
                          : late
                            ? "font-semibold text-amber-900"
                            : "font-semibold text-muted"
                    }
                  >
                    {i.status === "received"
                      ? `Recebida · ${money(i.amountCents)}`
                      : i.status === "cancelled"
                        ? `Cancelada · ${money(i.amountCents)}`
                        : late
                          ? `Atrasada · ${money(i.amountCents)}`
                          : `A receber · ${money(i.amountCents)}`}
                  </span>
                </li>
              );
            })}
          </ul>
          {plannedCents > 0 && (
            <p className="text-xs text-muted">
              Recebido {money(receivedCents)} de {money(plannedCents)} previsto
              {nextInstallment ? ` · próxima: ${formatShortDate(nextInstallment.dueOn)}` : ""}.
            </p>
          )}
        </section>
      )}

      {billable && canRegister && !paying && (
        <div className="flex gap-2">
          <Button type="button" className="flex-1" disabled={awaiting} onClick={() => setPaying(true)}>
            {awaiting ? "Atualizando…" : formLabel}
          </Button>
          {charge && (
            <a
              href={charge}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center justify-center gap-2 rounded-xl border border-turf/20 bg-lime-soft/50 px-4 py-2.5 text-sm font-semibold text-turf transition hover:bg-lime-soft"
            >
              <WhatsAppIcon className="h-4 w-4" />
              Cobrar
            </a>
          )}
        </div>
      )}

      {paying && (
        <PaymentForm
          student={s}
          today={today}
          canDiscount={canEdit}
          installment={nextInstallment}
          actions={actions}
          onCancel={() => setPaying(false)}
          onDone={(text) => {
            setPaying(false);
            setAwaitingAfter(latestKey);
            onMessage(text);
          }}
        />
      )}

      <section className="space-y-1.5">
        <SectionTitle count={s.payments.filter((p) => !p.voided).length}>Pagamentos</SectionTitle>
        <PaymentList student={s} canVoid={canEdit} actions={actions} onMessage={onMessage} />
      </section>

      {canEdit && (
        <button
          type="button"
          onClick={onEdit}
          className="flex w-full items-center justify-between rounded-2xl border border-line bg-white px-4 py-3 text-left transition hover:bg-sand/70"
        >
          <span>
            <span className="block text-sm font-semibold text-ink">Editar matrícula</span>
            <span className="block text-xs text-muted">Nome, WhatsApp, plano, valor e vencimento</span>
          </span>
          <span aria-hidden className="text-lg leading-none text-muted/60">
            ›
          </span>
        </button>
      )}
    </div>
  );
}

function Fact({
  label,
  value,
  hint,
  danger,
  top,
  left,
}: {
  label: string;
  value: string;
  hint?: string;
  danger?: boolean;
  top?: boolean;
  left?: boolean;
}) {
  return (
    <div className={`px-4 py-3 ${top ? "border-t border-line" : ""} ${left ? "border-l border-line" : ""}`}>
      <dt className="text-[11px] font-semibold uppercase tracking-wide text-muted">{label}</dt>
      <dd className={`mt-0.5 text-sm font-semibold tabular-nums ${danger ? "text-danger" : "text-ink"}`}>
        {value}
        {hint && <span className={`ml-1 text-xs font-normal ${danger ? "text-danger" : "text-muted"}`}>{hint}</span>}
      </dd>
    </div>
  );
}

function PaymentForm({
  student: s,
  today,
  canDiscount,
  installment,
  actions,
  onCancel,
  onDone,
}: {
  student: Row;
  today: string;
  /** Só o dono dá desconto (o servidor confere de novo). */
  canDiscount: boolean;
  installment?: { id: string; sequence: number; dueOn: string; amountCents: number } | undefined;
  actions: ClassStudentActions;
  onCancel: () => void;
  onDone: (text: string) => void;
}) {
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [needsConfirm, setNeedsConfirm] = useState(false);
  const [paidOn, setPaidOn] = useState(today);
  const previousCents = !installment && s.nextDueDate ? partialCentsForDue(s.payments, s.nextDueDate) : 0;
  const owedCents = installment
    ? installment.amountCents
    : Math.max(0, (s.priceCents ?? 0) - previousCents);
  const [amount, setAmount] = useState(centsToInput(owedCents || s.priceCents));
  const [discount, setDiscount] = useState("");
  const [showDiscount, setShowDiscount] = useState(false);
  const cents = parseBRLToCents(amount);
  const discountCents = parseBRLToCents(discount);
  const settle =
    !installment && typeof cents === "number" && s.priceCents !== null
      ? settleClassPayment({
          priceCents: s.priceCents,
          previousCents,
          amountCents: cents,
          discountCents: typeof discountCents === "number" ? discountCents : 0,
        })
      : null;
  const partial = settle !== null && !settle.complete;
  const nextDue =
    s.nextDueDate && s.planMonths ? addMonthsOnDueDay(s.nextDueDate, s.planMonths, dayOfISO(s.nextDueDate)) : null;
  const cycle = currentCycleInstallments(s.installments, s.nextDueDate);
  const cycleTotal = cycle.length;

  function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const fd = new FormData(e.currentTarget);
    fd.set("studentId", s.id);
    if (installment) fd.set("installmentId", installment.id);
    if (needsConfirm) fd.set("confirmPartial", "true");
    setError(null);
    startTransition(async () => {
      const result = await actions.registerPayment(fd);
      if (!result.ok) {
        setError(result.error);
        setNeedsConfirm(result.needsConfirm === true);
        return;
      }
      if (result.installment || installment) {
        onDone(`Parcela registrada. Cobertura até ${formatShortDate(result.nextDueDate)}.`);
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
    <form onSubmit={submit} className="space-y-3 rounded-2xl border border-turf/25 bg-lime-soft/30 p-4">
      <p className="text-sm font-bold text-ink">{installment ? "Registrar parcela" : "Registrar pagamento"}</p>
      {installment && (
        <p className="text-xs text-muted">
          {installment.sequence}ª de {cycleTotal || "?"} · vencimento {formatShortDate(installment.dueOn)}
        </p>
      )}
      <div className="grid grid-cols-2 gap-2.5">
        <DateField
          label={installment ? "Caiu em" : "Pagou em"}
          name="paidOn"
          value={paidOn}
          today={today}
          maxDate={today}
          onChange={setPaidOn}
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
      <Select label="Forma" name="paymentMethod" defaultValue={s.paymentMethod ?? "pix"}>
        {STUDENT_PAYMENT_METHODS.map((m) => (
          <option key={m.value} value={m.value}>
            {m.label}
          </option>
        ))}
      </Select>
      {canDiscount &&
        (showDiscount ? (
          <div className="grid grid-cols-[7rem_1fr] gap-2.5">
            <Input
              label="Desconto (R$)"
              name="discount"
              inputMode="decimal"
              value={discount}
              onChange={(e) => {
                setDiscount(e.target.value);
                setNeedsConfirm(false);
              }}
            />
            <Input
              label="Motivo"
              name="discountReason"
              maxLength={DISCOUNT_REASON_MAX}
              required={discount.trim() !== ""}
              placeholder="Ex.: 2 aulas canceladas por chuva"
            />
          </div>
        ) : (
          <button
            type="button"
            onClick={() => setShowDiscount(true)}
            className="text-xs font-semibold text-turf underline"
          >
            + Dar desconto
          </button>
        ))}
      {!installment && previousCents > 0 && (
        <p className="text-xs text-muted">
          Já pago neste vencimento: {money(previousCents)} (parcial). Falta {money(owedCents)}.
        </p>
      )}
      <p className={`text-xs ${partial || settle?.discountError ? "font-semibold text-amber-900" : "text-muted"}`}>
        {installment
          ? `Marca a ${installment.sequence}ª como recebida. A cobertura do plano não muda.`
          : settle?.discountError
            ? `${settle.discountError} (${money(owedCents)}).`
            : partial
              ? `Faltam ${money(settle?.missingCents ?? 0)} para fechar o plano (${money(s.priceCents ?? 0)}): fica como parcial e o vencimento não muda.`
              : s.nextDueDate && nextDue
                ? `Cobre de ${formatShortDate(s.nextDueDate)} a ${formatShortDate(nextDue)}. Próximo vencimento: ${formatShortDate(nextDue)}.`
                : null}
      </p>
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

function PaymentList({
  student: s,
  canVoid,
  actions,
  onMessage,
}: {
  student: Row;
  canVoid: boolean;
  actions: ClassStudentActions;
  onMessage: (text: string, error?: boolean) => void;
}) {
  const [pending, startTransition] = useTransition();
  const [confirmId, setConfirmId] = useState<string | null>(null);
  const latestActive = s.payments.find((p) => !p.voided);

  if (s.payments.length === 0) {
    return (
      <p className="rounded-2xl border border-dashed border-line bg-white/60 px-4 py-4 text-center text-sm text-muted">
        Nenhum pagamento registrado ainda.
      </p>
    );
  }

  return (
    <ul className="divide-y divide-line overflow-hidden rounded-2xl border border-line bg-white">
      {s.payments.map((p) => (
        <li key={p.id} className={`px-4 py-2.5 ${p.voided ? "opacity-55" : ""}`}>
          <div className="flex items-baseline justify-between gap-3">
            <p className={`text-sm font-semibold tabular-nums text-ink ${p.voided ? "line-through" : ""}`}>
              {money(p.amountCents)}
              {p.kind === "fee" && <span className="ml-2 text-[11px] font-semibold text-amber-800">multa</span>}
              {p.partial && p.kind !== "fee" && (
                <span className="ml-2 text-[11px] font-semibold text-amber-800">parcial</span>
              )}
              {p.voided && <span className="ml-2 text-[11px] font-semibold text-muted">desfeito</span>}
            </p>
            <p className="shrink-0 text-xs text-muted">
              {formatShortDate(p.paidOn)} · {studentPaymentMethodLabel(p.method)}
            </p>
          </div>
          {p.discountCents > 0 && (
            <p className="mt-0.5 text-xs text-ink">
              Desconto de {money(p.discountCents)}
              {p.discountReason ? ` · ${p.discountReason}` : ""}
            </p>
          )}
          {p.kind === "fee" && p.discountReason && (
            <p className="mt-0.5 text-xs text-ink">{p.discountReason}</p>
          )}
          <p className="mt-0.5 text-xs text-muted">
            {p.kind === "fee"
              ? "Multa / residual no encerramento"
              : p.partial
                ? "Não mudou o vencimento"
                : `Cobre ${formatShortDate(p.periodStart)} a ${formatShortDate(p.periodEnd)}`}
            {p.createdByName ? ` · por ${p.createdByName}` : ""}
          </p>
          {canVoid && latestActive?.id === p.id && (
            <div className="mt-1.5 text-xs">
              {confirmId === p.id ? (
                <span className="flex flex-wrap items-center gap-x-3 gap-y-1">
                  <span className="text-ink">Desfazer este pagamento?</span>
                  <button
                    type="button"
                    disabled={pending}
                    className="font-semibold text-danger hover:underline"
                    onClick={() =>
                      startTransition(async () => {
                        const result = await actions.voidPayment(p.id);
                        setConfirmId(null);
                        if (!result.ok) onMessage(result.error, true);
                        else onMessage(result.notice ?? "Pagamento desfeito.");
                      })
                    }
                  >
                    Sim, desfazer
                  </button>
                  <button type="button" className="font-semibold text-muted hover:underline" onClick={() => setConfirmId(null)}>
                    Não
                  </button>
                </span>
              ) : (
                <button type="button" className="font-semibold text-muted hover:text-ink hover:underline" onClick={() => setConfirmId(p.id)}>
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

/* ───────── Editar e matricular ───────── */

function EditEnrollment({
  slug,
  student: s,
  today,
  actions,
  onBack,
  onSaved,
  onEnded,
}: {
  slug: string;
  student: Row;
  today: string;
  actions: ClassStudentActions;
  onBack: () => void;
  onSaved: () => void;
  onEnded: () => void;
}) {
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [confirmEnd, setConfirmEnd] = useState(false);
  const [cancelFee, setCancelFee] = useState("");
  const openExpected = currentCycleInstallments(s.installments, s.nextDueDate).filter((i) => i.status === "expected");
  const name = s.name.trim() || "aluno";

  function save(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const fd = new FormData(e.currentTarget);
    fd.set("studentId", s.id);
    setError(null);
    startTransition(async () => {
      const result = await actions.updateStudent(fd);
      if (!result.ok) setError(result.error);
      else onSaved();
    });
  }

  function end(e?: FormEvent<HTMLFormElement>) {
    e?.preventDefault();
    const fd = e ? new FormData(e.currentTarget) : new FormData();
    if (openExpected.length > 0) fd.set("confirmCancelInstallments", "true");
    setError(null);
    startTransition(async () => {
      const result = await actions.endStudent(s.id, fd);
      if (!result.ok) {
        setError(result.error);
        setConfirmEnd(true);
      } else onEnded();
    });
  }

  return (
    <div className="space-y-4">
      <BackButton label={name} onClick={onBack} />
      <div>
        <h3 className="font-display text-xl font-bold text-ink">Editar matrícula</h3>
        <p className="text-sm text-muted">{name}</p>
      </div>

      <form onSubmit={save} className="space-y-3">
        <div className="space-y-2.5 rounded-2xl border border-line bg-white p-4">
          <EnrollmentFields slug={slug} initial={s} today={today} />
        </div>
        {error && !confirmEnd && <p className="rounded-xl bg-danger/10 px-3 py-2 text-sm text-danger">{error}</p>}
        <div className="flex gap-2">
          <Button type="button" variant="secondary" className="flex-1" disabled={pending} onClick={onBack}>
            Cancelar
          </Button>
          <Button type="submit" className="flex-1" disabled={pending}>
            {pending ? "Salvando…" : "Salvar"}
          </Button>
        </div>
      </form>

      <div className="border-t border-line pt-4">
        {confirmEnd ? (
          <form onSubmit={end} className="space-y-3 rounded-2xl border border-danger/25 bg-danger/5 p-4">
            <p className="text-sm text-ink">
              Encerrar a matrícula de <span className="font-semibold">{name}</span>? Ele sai da turma; os pagamentos
              continuam no histórico.
            </p>
            {openExpected.length > 0 && (
              <div className="space-y-2.5 rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-950">
                <p className="font-semibold">
                  Ainda há {openExpected.length}{" "}
                  {openExpected.length === 1 ? "parcela a receber" : "parcelas a receber"}. Elas saem do previsto de
                  caixa.
                </p>
                <ul className="space-y-1 text-xs">
                  {openExpected.map((i) => (
                    <li key={i.id}>
                      {i.sequence}ª · {formatShortDate(i.dueOn)} · {money(i.amountCents)}
                    </li>
                  ))}
                </ul>
                <Input
                  label="Ainda vai entrar (multa / residual)"
                  name="cancelFee"
                  inputMode="decimal"
                  value={cancelFee}
                  onChange={(e) => setCancelFee(e.target.value)}
                  placeholder="0,00"
                />
                {cancelFee.trim() !== "" && parseBRLToCents(cancelFee) !== 0 && (
                  <>
                    <Input
                      label="Motivo"
                      name="cancelFeeReason"
                      maxLength={CANCEL_FEE_REASON_MAX}
                      required
                      placeholder="Ex.: cancelamento antecipado · multa do contrato"
                    />
                    <Select label="Forma" name="cancelFeeMethod" defaultValue={s.paymentMethod ?? "pix"}>
                      {STUDENT_PAYMENT_METHODS.map((m) => (
                        <option key={m.value} value={m.value}>
                          {m.label}
                        </option>
                      ))}
                    </Select>
                  </>
                )}
              </div>
            )}
            {error && <p className="rounded-xl bg-danger/10 px-3 py-2 text-sm text-danger">{error}</p>}
            <div className="flex gap-2">
              <Button
                type="button"
                variant="secondary"
                className="flex-1"
                disabled={pending}
                onClick={() => {
                  setConfirmEnd(false);
                  setError(null);
                }}
              >
                Voltar
              </Button>
              <Button type="submit" variant="danger" className="flex-1" disabled={pending}>
                {pending ? "Encerrando…" : openExpected.length > 0 ? "Encerrar e ajustar caixa" : "Encerrar matrícula"}
              </Button>
            </div>
          </form>
        ) : (
          <button
            type="button"
            onClick={() => setConfirmEnd(true)}
            className="w-full rounded-xl px-3 py-2 text-center text-sm font-semibold text-danger transition hover:bg-danger/5"
          >
            Encerrar matrícula…
          </button>
        )}
      </div>
    </div>
  );
}

function AddStudent({
  slug,
  today,
  actions,
  onBack,
  onAdded,
}: {
  slug: string;
  today: string;
  actions: ClassStudentActions;
  onBack: () => void;
  onAdded: () => void;
}) {
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);

  function add(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const fd = new FormData(e.currentTarget);
    setError(null);
    startTransition(async () => {
      const result = await actions.addStudent(fd);
      if (!result.ok) setError(result.error);
      else onAdded();
    });
  }

  return (
    <div className="space-y-4">
      <BackButton label="Alunos" onClick={onBack} />
      <h3 className="font-display text-xl font-bold text-ink">Matricular aluno</h3>
      <form onSubmit={add} className="space-y-3">
        <div className="space-y-2.5 rounded-2xl border border-line bg-white p-4">
          <EnrollmentFields slug={slug} today={today} />
        </div>
        {error && <p className="rounded-xl bg-danger/10 px-3 py-2 text-sm text-danger">{error}</p>}
        <div className="flex gap-2">
          <Button type="button" variant="secondary" className="flex-1" disabled={pending} onClick={onBack}>
            Cancelar
          </Button>
          <Button type="submit" className="flex-1" disabled={pending}>
            {pending ? "Salvando…" : "Matricular"}
          </Button>
        </div>
      </form>
    </div>
  );
}
