"use client";

import { FormEvent, useMemo, useRef, useState, useTransition } from "react";
import {
  addClassStudentAction,
  createClassGroupAction,
  createCoachAction,
  endClassGroupAction,
  removeClassStudentAction,
  removeCoachAction,
  updateClassGroupAction,
  updateCoachAction,
} from "@/lib/class-actions";
import { CLASS_MODALITIES, CLASS_MODALITY_LABEL } from "@/lib/class-modality";
import {
  generateTimeOptions,
  minuteToTime,
  timeToMinute,
  weekdayName,
} from "@/lib/time";
import { centsToInput, formatBRL, parseBRLToCents, priceForDuration } from "@/lib/money";
import { CLASS_BILLING_OPTIONS, CLASS_GRACE_DAYS_MAX, NEW_COACH, type ClassBilling } from "@/lib/class-billing";
import { updateClassGraceDaysAction } from "@/lib/class-actions";
import { Button, Input, Select } from "./ui";
import { PhoneInput } from "./phone-input";
import { CustomerFields } from "./customer-fields";
import { Sheet } from "./admin-panels";
import type { FieldDTO, VenueDTO } from "./admin-panels";
import { ClassStudents, classStudentActions } from "./class-students";
import type { ClassSlotConflictDTO } from "@/lib/class-conflicts";
import {
  StudentStatusBadge,
  billingSummary,
  withStatus,
  type BillingStudentDTO,
} from "./class-billing";

const WEEKDAY_ORDER = [1, 2, 3, 4, 5, 6, 0];
/** Mensalidades em atraso: quantos aparecem antes do "Ver mais" (até 6, mostra todos). */
const ATTENTION_PREVIEW = 5;
const ATTENTION_COLLAPSE_AT = 6;

export type ClassStudentDTO = BillingStudentDTO;

export type CoachDTO = {
  id: string;
  name: string;
  phone: string | null;
  activeClasses: number;
};

export type ClassGroupDTO = {
  id: string;
  fieldId: string;
  fieldName: string;
  name: string;
  modality: string;
  coachId: string | null;
  coachName: string | null;
  coachPhone: string | null;
  capacity: number | null;
  filledSpots: number;
  weekdays: number[];
  startMinute: number;
  endMinute: number;
  notes: string | null;
  /** Valor por hora (centavos); null = a combinar */
  hourlyPriceCents: number | null;
  /** coach = professor cuida dos alunos; venue = arena controla mensalidades */
  billing: ClassBilling;
  students: ClassStudentDTO[];
};

type PendingConflict = { data: ClassSlotConflictDTO; fd: FormData };

/** Espaço ocupado nos horários da turma: mostra o que está lá e o que dá para fazer. */
function ConflictPanel({
  conflict,
  className,
  pending,
  onSwap,
  onSaveAnyway,
  onBack,
}: {
  conflict: ClassSlotConflictDTO;
  className: string;
  pending: boolean;
  onSwap: () => void;
  onSaveAnyway: () => void;
  onBack: () => void;
}) {
  const { swap } = conflict;
  const canSwap = swap && !swap.blockedBy;
  return (
    <div className="space-y-3 rounded-xl border border-amber-300 bg-amber-50 p-3 text-sm text-amber-950" role="alert">
      <p className="font-semibold">{conflict.fieldName} já está ocupada em horários desta turma:</p>
      <ul className="list-disc space-y-0.5 pl-5">
        {conflict.classes.map((c) => (
          <li key={c.id}>
            Turma <span className="font-semibold">{c.name}</span> · {c.label}
          </li>
        ))}
        {conflict.series.map((s, i) => (
          <li key={`s${i}`}>
            <span className="font-semibold">{s.name}</span> · {s.label}
          </li>
        ))}
        {conflict.bookings.map((b, i) => (
          <li key={`b${i}`}>
            <span className="font-semibold">{b.name}</span> · {b.label}
          </li>
        ))}
        {conflict.dayUses.map((d, i) => (
          <li key={`d${i}`}>
            <span className="font-semibold">{d.name}</span> · {d.label}
          </li>
        ))}
        {conflict.moreBookings > 0 && <li>e mais {conflict.moreBookings} reserva(s) nas próximas semanas</li>}
      </ul>
      {swap && canSwap && (
        <p>
          Dá para trocar: <span className="font-semibold">{className || "esta turma"}</span> vai para {conflict.fieldName}{" "}
          e <span className="font-semibold">{swap.className}</span> vai para {swap.toFieldName}.
        </p>
      )}
      {swap?.blockedBy && (
        <p>
          Não dá para trocar: em {swap.toFieldName}, {swap.className} bateria com {swap.blockedBy.join(", ")}.
        </p>
      )}
      <p className="text-xs">Se salvar mesmo assim, a turma não entra na Agenda nos dias em que o espaço estiver ocupado.</p>
      <div className="flex flex-wrap gap-2">
        {canSwap && (
          <Button type="button" disabled={pending} onClick={onSwap}>
            {pending ? "Trocando…" : "Trocar as quadras"}
          </Button>
        )}
        <Button type="button" variant="secondary" disabled={pending} onClick={onSaveAnyway}>
          Salvar mesmo assim
        </Button>
        <Button type="button" variant="ghost" disabled={pending} onClick={onBack}>
          Escolher outro horário ou espaço
        </Button>
      </div>
    </div>
  );
}

function modalityLabel(value: string) {
  return CLASS_MODALITY_LABEL[value as keyof typeof CLASS_MODALITY_LABEL] ?? value;
}

function weekdaysLabel(days: number[]) {
  return [...days]
    .sort((a, b) => WEEKDAY_ORDER.indexOf(a) - WEEKDAY_ORDER.indexOf(b))
    .map((d) => weekdayName(d).slice(0, 3))
    .join(", ");
}

function ClassFormFields({
  fields,
  coaches,
  times,
  initial,
}: {
  fields: FieldDTO[];
  coaches: CoachDTO[];
  times: string[];
  initial?: Partial<{
    fieldId: string;
    name: string;
    modality: string;
    coachId: string;
    capacity: string;
    filledSpots: string;
    weekdays: number[];
    start: string;
    end: string;
    notes: string;
    price: string;
    billing: ClassBilling;
  }>;
}) {
  const selectedDays = new Set(initial?.weekdays ?? [new Date().getDay()]);
  const [billing, setBilling] = useState<ClassBilling>(initial?.billing ?? "coach");
  const [startStr, setStartStr] = useState(initial?.start ?? times[0]);
  const [endStr, setEndStr] = useState(initial?.end ?? times[0]);
  const [priceStr, setPriceStr] = useState(initial?.price ?? "");
  const [coachChoice, setCoachChoice] = useState(initial?.coachId ?? "");
  const hourly = parseBRLToCents(priceStr);
  const lesson =
    typeof hourly === "number" ? priceForDuration(hourly, timeToMinute(endStr) - timeToMinute(startStr)) : null;
  return (
    <>
      <Input label="Nome da turma" name="name" required defaultValue={initial?.name} autoFocus />
      <Select label="Modalidade" name="modality" defaultValue={initial?.modality ?? "futebol"}>
        {CLASS_MODALITIES.map((m) => (
          <option key={m} value={m}>
            {CLASS_MODALITY_LABEL[m]}
          </option>
        ))}
      </Select>
      <Select label="Campo" name="fieldId" defaultValue={initial?.fieldId ?? fields[0]?.id} required>
        {fields.map((f) => (
          <option key={f.id} value={f.id}>
            {f.name}
          </option>
        ))}
      </Select>
      <fieldset>
        <legend className="mb-1.5 text-xs font-semibold uppercase tracking-wide text-muted">
          Dias da semana
        </legend>
        <div className="flex flex-wrap gap-1.5">
          {WEEKDAY_ORDER.map((d) => (
            <label
              key={d}
              className="inline-flex cursor-pointer items-center gap-1.5 rounded-full border border-line bg-white px-2.5 py-1 text-xs font-semibold text-ink has-[:checked]:border-turf has-[:checked]:bg-lime-soft has-[:checked]:text-turf-deep"
            >
              <input
                type="checkbox"
                name="weekday"
                value={d}
                defaultChecked={selectedDays.has(d)}
                className="sr-only"
              />
              {weekdayName(d).slice(0, 3)}
            </label>
          ))}
        </div>
      </fieldset>
      <div className="grid grid-cols-2 gap-2">
        <Select
          label="Início"
          name="startTime"
          value={startStr}
          onChange={(e) => setStartStr(e.target.value)}
          required
        >
          {times.map((t) => (
            <option key={t} value={t}>
              {t}
            </option>
          ))}
        </Select>
        <Select label="Fim" name="endTime" value={endStr} onChange={(e) => setEndStr(e.target.value)} required>
          {times.map((t) => (
            <option key={t} value={t}>
              {t}
            </option>
          ))}
        </Select>
      </div>
      <Input
        label="Valor por hora (R$)"
        name="price"
        inputMode="decimal"
        placeholder="A combinar"
        value={priceStr}
        onChange={(e) => setPriceStr(e.target.value)}
        hint={
          lesson !== null && timeToMinute(endStr) > timeToMinute(startStr)
            ? `Cada aula de ${minuteToTime(timeToMinute(startStr))}–${minuteToTime(timeToMinute(endStr))}: ${formatBRL(lesson)}`
            : "Vazio: as aulas ficam “a combinar”."
        }
      />
      <Select label="Professor" name="coachId" value={coachChoice} onChange={(e) => setCoachChoice(e.target.value)}>
        <option value="">Sem professor</option>
        {coaches.map((c) => (
          <option key={c.id} value={c.id}>
            {c.name}
          </option>
        ))}
        <option value={NEW_COACH}>+ Novo professor…</option>
      </Select>
      {coachChoice === NEW_COACH && (
        <div className="space-y-2.5 rounded-xl border border-line bg-white/60 p-3">
          <Input label="Nome do professor" name="newCoachName" required maxLength={80} />
          <PhoneInput label="WhatsApp do professor (opcional)" name="newCoachPhone" />
        </div>
      )}
      <Select
        label="Quem cobra os alunos"
        name="billing"
        value={billing}
        onChange={(e) => setBilling(e.target.value === "venue" ? "venue" : "coach")}
        hint={CLASS_BILLING_OPTIONS.find((o) => o.value === billing)?.hint}
      >
        {CLASS_BILLING_OPTIONS.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </Select>
      <div className="grid grid-cols-2 gap-2">
        <Input
          label="Capacidade"
          name="capacity"
          type="number"
          min={1}
          max={200}
          defaultValue={initial?.capacity}
        />
        {billing === "coach" ? (
          <Input
            label="Vagas preenchidas"
            name="filledSpots"
            type="number"
            min={0}
            max={200}
            defaultValue={initial?.filledSpots ?? "0"}
          />
        ) : (
          <>
            <input type="hidden" name="filledSpots" value={initial?.filledSpots ?? "0"} />
            <p className="self-end pb-2 text-xs text-muted">Vagas contadas pelos alunos matriculados.</p>
          </>
        )}
      </div>
      <Input label="Observações" name="notes" defaultValue={initial?.notes} />
    </>
  );
}

/** Professores da arena: cadastrar, corrigir nome e WhatsApp e remover quem não tem turma ativa. */
function CoachesManager({ slug, coaches }: { slug: string; coaches: CoachDTO[] }) {
  const [pending, startTransition] = useTransition();
  const [editingId, setEditingId] = useState<string | null>(null);
  const [removingId, setRemovingId] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const [message, setMessage] = useState<{ text: string; error?: boolean } | null>(null);

  function run(action: () => Promise<{ ok: boolean; error?: string }>, done: string, after: () => void) {
    setMessage(null);
    startTransition(async () => {
      const result = await action();
      if (!result.ok) {
        setMessage({ text: result.error ?? "Não foi possível salvar", error: true });
        return;
      }
      after();
      setMessage({ text: done });
    });
  }

  function save(e: FormEvent<HTMLFormElement>, coachId: string) {
    e.preventDefault();
    const fd = new FormData(e.currentTarget);
    fd.set("coachId", coachId);
    run(() => updateCoachAction(slug, fd), "Professor atualizado.", () => setEditingId(null));
  }

  function create(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const fd = new FormData(e.currentTarget);
    run(() => createCoachAction(slug, fd), "Professor cadastrado.", () => setAdding(false));
  }

  return (
    <div className="space-y-3">
      {message && (
        <p
          role="status"
          className={`rounded-xl px-3 py-2 text-sm ${message.error ? "bg-danger/10 text-danger" : "bg-lime-soft/60 text-turf-deep"}`}
        >
          {message.text}
        </p>
      )}
      {coaches.length === 0 ? (
        <p className="text-sm text-muted">Nenhum professor cadastrado.</p>
      ) : (
        <ul className="divide-y divide-line overflow-hidden rounded-xl border border-line bg-white/80">
          {coaches.map((c) => (
            <li key={c.id} className="px-3 py-2.5">
              {editingId === c.id ? (
                <form onSubmit={(e) => save(e, c.id)} className="space-y-2">
                  <Input label="Nome" name="name" required maxLength={80} defaultValue={c.name} />
                  <PhoneInput label="WhatsApp (opcional)" name="phone" defaultValue={c.phone ?? ""} />
                  <p className="text-xs text-muted">As turmas dele e as aulas futuras passam a mostrar o novo nome e telefone.</p>
                  <div className="flex gap-2">
                    <Button type="button" variant="secondary" className="flex-1" disabled={pending} onClick={() => setEditingId(null)}>
                      Cancelar
                    </Button>
                    <Button type="submit" className="flex-1" disabled={pending}>
                      {pending ? "Salvando…" : "Salvar"}
                    </Button>
                  </div>
                </form>
              ) : (
                <>
                  <div className="flex flex-wrap items-center gap-2">
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-semibold text-ink">{c.name}</p>
                      <p className="text-xs text-muted">
                        {c.phone || "Sem WhatsApp"} · {c.activeClasses}{" "}
                        {c.activeClasses === 1 ? "turma ativa" : "turmas ativas"}
                      </p>
                    </div>
                    <Button type="button" variant="ghost" disabled={pending} onClick={() => setEditingId(c.id)}>
                      Editar
                    </Button>
                    {c.activeClasses === 0 && (
                      <Button
                        type="button"
                        variant="ghost"
                        className="text-danger"
                        disabled={pending}
                        onClick={() => setRemovingId(c.id)}
                      >
                        Remover
                      </Button>
                    )}
                  </div>
                  {removingId === c.id && (
                    <div className="mt-2 flex flex-wrap items-center gap-2 text-xs">
                      <span className="text-ink">Remover {c.name}?</span>
                      <button
                        type="button"
                        className="font-semibold text-danger underline"
                        disabled={pending}
                        onClick={() => run(() => removeCoachAction(slug, c.id), "Professor removido.", () => setRemovingId(null))}
                      >
                        Sim, remover
                      </button>
                      <button type="button" className="font-semibold text-muted underline" onClick={() => setRemovingId(null)}>
                        Não
                      </button>
                    </div>
                  )}
                </>
              )}
            </li>
          ))}
        </ul>
      )}
      {adding ? (
        <form onSubmit={create} className="space-y-2 rounded-xl border border-line bg-white p-3">
          <Input label="Nome do professor" name="name" required maxLength={80} autoFocus />
          <PhoneInput label="WhatsApp (opcional)" name="phone" />
          <div className="flex gap-2">
            <Button type="button" variant="secondary" className="flex-1" disabled={pending} onClick={() => setAdding(false)}>
              Cancelar
            </Button>
            <Button type="submit" className="flex-1" disabled={pending}>
              {pending ? "Salvando…" : "Cadastrar"}
            </Button>
          </div>
        </form>
      ) : (
        <Button type="button" variant="secondary" className="w-full" disabled={pending} onClick={() => setAdding(true)}>
          + Cadastrar professor
        </Button>
      )}
      <p className="text-xs text-muted">Para remover quem tem turma ativa, troque antes o professor dessas turmas.</p>
    </div>
  );
}

/** Quem das turmas cobradas pela arena precisa de atenção (bloqueado, atrasado, vence em breve). */
function BillingOverview({
  slug,
  classes,
  today,
  graceDays,
  canEdit,
  onOpenClass,
}: {
  slug: string;
  classes: ClassGroupDTO[];
  today: string;
  graceDays: number;
  canEdit: boolean;
  onOpenClass: (classId: string) => void;
}) {
  const [pending, startTransition] = useTransition();
  const [graceError, setGraceError] = useState<string | null>(null);
  const [editingGrace, setEditingGrace] = useState(false);
  const [showAll, setShowAll] = useState(false);
  const sectionRef = useRef<HTMLElement>(null);
  // Quem deve há mais tempo primeiro (vencimento mais antigo).
  const attention = classes
    .flatMap((c) => withStatus(c.students, today, graceDays).map((s) => ({ ...s, classId: c.id, className: c.name })))
    .filter((s) => s.status === "blocked" || s.status === "late")
    .sort(
      (a, b) =>
        (a.nextDueDate ?? "").localeCompare(b.nextDueDate ?? "") || a.name.localeCompare(b.name, "pt-BR"),
    );
  const collapsible = attention.length > ATTENTION_COLLAPSE_AT;
  const visible = collapsible && !showAll ? attention.slice(0, ATTENTION_PREVIEW) : attention;

  function collapse() {
    setShowAll(false);
    const top = sectionRef.current?.getBoundingClientRect().top;
    if (top !== undefined && top < 0) sectionRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
  }

  function saveGrace(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const fd = new FormData(e.currentTarget);
    setGraceError(null);
    startTransition(async () => {
      const result = await updateClassGraceDaysAction(slug, fd);
      if (!result.ok) setGraceError(result.error);
      else setEditingGrace(false);
    });
  }

  return (
    <section ref={sectionRef} className="scroll-mt-4 space-y-2 rounded-2xl border border-line bg-white/70 p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="font-display text-base font-bold text-ink">
          Mensalidades
          {attention.length > 0 && (
            <span className="ml-2 font-sans text-xs font-semibold text-danger">{attention.length} em atraso</span>
          )}
        </h3>
        {canEdit && !editingGrace && (
          <button type="button" className="text-xs font-semibold text-muted underline" onClick={() => setEditingGrace(true)}>
            Tolerância: {graceDays} {graceDays === 1 ? "dia" : "dias"}
          </button>
        )}
      </div>
      {canEdit && editingGrace && (
        <form onSubmit={saveGrace} className="flex items-end gap-2">
          <Input
            label="Dias depois do vencimento até bloquear"
            name="classGraceDays"
            type="number"
            min={0}
            max={CLASS_GRACE_DAYS_MAX}
            defaultValue={graceDays}
            className="w-24"
          />
          <Button type="submit" disabled={pending}>
            {pending ? "Salvando…" : "Salvar"}
          </Button>
          <Button type="button" variant="ghost" disabled={pending} onClick={() => setEditingGrace(false)}>
            Cancelar
          </Button>
        </form>
      )}
      {graceError && <p className="text-sm text-danger">{graceError}</p>}
      {attention.length === 0 ? (
        <p className="text-sm text-muted">Nenhuma mensalidade em atraso.</p>
      ) : (
        <div className="overflow-hidden rounded-xl border border-line bg-white/80">
          <ul className="divide-y divide-line">
            {visible.map((s) => (
              <li key={s.id}>
                <button
                  type="button"
                  onClick={() => onOpenClass(s.classId)}
                  className="flex w-full flex-wrap items-center gap-2 px-3 py-2 text-left hover:bg-lime-soft/40"
                >
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-semibold text-ink">{s.name}</span>
                    <span className="block text-xs text-muted">{s.className}</span>
                  </span>
                  <StudentStatusBadge status={s.status} nextDueDate={s.nextDueDate} today={today} />
                </button>
              </li>
            ))}
          </ul>
          {collapsible && (
            <button
              type="button"
              aria-expanded={showAll}
              onClick={() => (showAll ? collapse() : setShowAll(true))}
              className="w-full border-t border-line px-3 py-2 text-center text-sm font-semibold text-turf transition hover:bg-lime-soft/40"
            >
              {showAll ? "Mostrar menos" : `Ver mais ${attention.length - ATTENTION_PREVIEW}`}
            </button>
          )}
        </div>
      )}
    </section>
  );
}

export function AdminClassesPanel({
  classes,
  coaches = [],
  slug,
  fields,
  venue,
  today,
  canEdit = false,
  canRegisterPayments = false,
}: {
  classes: ClassGroupDTO[];
  coaches?: CoachDTO[];
  slug: string;
  fields: FieldDTO[];
  venue: VenueDTO;
  /** Data de hoje no fuso da arena (situação das mensalidades) */
  today: string;
  /** Criar/editar/encerrar turma e matrícula — só o dono. */
  canEdit?: boolean;
  /** Registrar mensalidade do aluno — dono e gerente. */
  canRegisterPayments?: boolean;
}) {
  const [error, setError] = useState<string | null>(null);
  const [conflict, setConflict] = useState<PendingConflict | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const [creating, setCreating] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [studentsId, setStudentsId] = useState<string | null>(null);
  const [confirmId, setConfirmId] = useState<string | null>(null);
  const [managingCoaches, setManagingCoaches] = useState(false);

  const activeFields = useMemo(
    () => fields.filter((f) => f.active).sort((a, b) => a.sortOrder - b.sortOrder),
    [fields],
  );
  const times = useMemo(
    () => generateTimeOptions(venue.openHour, venue.closeHour, 15),
    [venue.openHour, venue.closeHour],
  );
  const sorted = useMemo(
    () =>
      [...classes].sort(
        (a, b) =>
          // numeric: "… 9h" antes de "… 16h"; sem diferenciar acento e maiúscula
          a.name.localeCompare(b.name, "pt-BR", { numeric: true, sensitivity: "base" }) ||
          a.startMinute - b.startMinute,
      ),
    [classes],
  );

  const editing = sorted.find((c) => c.id === editingId) || null;
  const managing = sorted.find((c) => c.id === studentsId) || null;
  const confirming = sorted.find((c) => c.id === confirmId) || null;
  const defaultStart = minuteToTime(venue.openHour * 60);
  const defaultEnd = minuteToTime(Math.min((venue.openHour + 1) * 60, venue.closeHour * 60));

  function withMinutes(fd: FormData) {
    fd.set("startMinute", String(timeToMinute(String(fd.get("startTime") || "00:00"))));
    fd.set("endMinute", String(timeToMinute(String(fd.get("endTime") || "00:00"))));
    fd.delete("startTime");
    fd.delete("endTime");
  }

  /** Envia a turma; com espaço ocupado, guarda o formulário para trocar ou salvar mesmo assim. */
  function submitClass(fd: FormData, mode: "create" | "edit") {
    setError(null);
    startTransition(async () => {
      const result = mode === "create" ? await createClassGroupAction(slug, fd) : await updateClassGroupAction(slug, fd);
      if (!result.ok) {
        const slotConflict = "conflict" in result ? (result.conflict as ClassSlotConflictDTO | undefined) : undefined;
        if (slotConflict) {
          setConflict({ data: slotConflict, fd });
          return;
        }
        setConflict(null);
        setError(result.error);
        return;
      }
      setConflict(null);
      if (mode === "create") setCreating(false);
      else setEditingId(null);
      if ("swappedWith" in result && result.swappedWith) setNotice("Quadras trocadas entre as duas turmas.");
    });
  }

  function resolveConflict(mode: "create" | "edit", extra: Record<string, string>) {
    if (!conflict) return;
    const fd = new FormData();
    conflict.fd.forEach((value, key) => fd.append(key, value));
    for (const [key, value] of Object.entries(extra)) fd.set(key, value);
    submitClass(fd, mode);
  }

  function createClass(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const fd = new FormData(e.currentTarget);
    withMinutes(fd);
    submitClass(fd, "create");
  }

  function saveClass(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!editing) return;
    const fd = new FormData(e.currentTarget);
    fd.set("classId", editing.id);
    withMinutes(fd);
    submitClass(fd, "edit");
  }

  function endClass(classId: string) {
    setError(null);
    startTransition(async () => {
      const result = await endClassGroupAction(slug, classId);
      if (!result.ok) {
        setError(result.error);
        return;
      }
      setConfirmId(null);
    });
  }

  function addStudent(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!managing) return;
    const fd = new FormData(e.currentTarget);
    fd.set("classId", managing.id);
    setError(null);
    startTransition(async () => {
      const result = await addClassStudentAction(slug, fd);
      if (!result.ok) {
        setError(result.error);
        return;
      }
      (e.target as HTMLFormElement).reset();
    });
  }

  function removeStudent(studentId: string) {
    setError(null);
    startTransition(async () => {
      const result = await removeClassStudentAction(slug, studentId);
      if (!result.ok) setError(result.error);
    });
  }

  return (
    <div className="space-y-4 animate-fade-up" style={{ animationDelay: "60ms" }}>
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h2 className="font-display text-xl font-bold text-ink">Turmas</h2>
          {sorted.length > 0 && (
            <p className="mt-0.5 text-sm text-muted">
              <span className="font-semibold text-ink">{sorted.length}</span>{" "}
              {sorted.length === 1 ? "turma ativa" : "turmas ativas"}
            </p>
          )}
        </div>
        {canEdit ? (
          <div className="flex gap-2">
            <Button
              type="button"
              variant="secondary"
              disabled={pending}
              onClick={() => {
                setError(null);
                setManagingCoaches(true);
              }}
            >
              Professores
            </Button>
            <Button
              type="button"
              variant="lime"
              disabled={pending || activeFields.length === 0}
              onClick={() => {
                setError(null);
                setConflict(null);
                setNotice(null);
                setCreating(true);
              }}
            >
              + Turma
            </Button>
          </div>
        ) : null}
      </div>

      {error && (
        <p className="rounded-xl bg-danger/10 px-3 py-2 text-sm text-danger" role="alert">
          {error}
        </p>
      )}
      {notice && (
        <p className="rounded-xl bg-lime-soft/70 px-3 py-2 text-sm text-ink" role="status">
          {notice}
        </p>
      )}

      {sorted.some((c) => c.billing === "venue") && (
        <BillingOverview
          slug={slug}
          classes={sorted.filter((c) => c.billing === "venue")}
          today={today}
          graceDays={venue.classGraceDays}
          canEdit={canEdit}
          onOpenClass={(id) => {
            setError(null);
            setStudentsId(id);
          }}
        />
      )}

      {sorted.length === 0 ? (
        <p className="rounded-2xl border border-dashed border-line bg-white/50 p-6 text-center text-sm text-muted">
          {canEdit
            ? "Nenhuma turma ativa. Use “+ Turma” para cadastrar."
            : "Nenhuma turma ativa."}
        </p>
      ) : (
        <ul className="space-y-3">
          {sorted.map((c) => (
            <li key={c.id} className="rounded-2xl border border-line bg-white/70 p-4">
              <div className="flex flex-wrap items-center gap-2">
                <p className="font-display text-base font-bold text-ink">{c.name}</p>
                <span className="rounded-full bg-lime-soft px-2 py-0.5 text-[0.65rem] font-bold uppercase tracking-wide text-turf-deep">
                  Turma
                </span>
              </div>
              <p className="mt-1 text-sm text-muted">
                {modalityLabel(c.modality)} · {weekdaysLabel(c.weekdays)} ·{" "}
                {minuteToTime(c.startMinute)}–{minuteToTime(c.endMinute)} · {c.fieldName} ·{" "}
                {c.hourlyPriceCents !== null ? (
                  <span className="font-semibold text-ink">{formatBRL(c.hourlyPriceCents)}/h</span>
                ) : (
                  "valor a combinar"
                )}
              </p>
              {(c.coachName || c.coachPhone) && (
                <p className="mt-0.5 text-xs text-muted">
                  {[c.coachName, c.coachPhone].filter(Boolean).join(" · ")}
                </p>
              )}
              {c.billing === "venue" ? (
                <p className="mt-1 text-xs text-muted">
                  Arena cobra os alunos ·{" "}
                  {c.capacity !== null
                    ? `${c.students.length} de ${c.capacity} vagas`
                    : `${c.students.length} ${c.students.length === 1 ? "aluno" : "alunos"}`}
                  {c.notes?.trim() ? ` · ${c.notes}` : ""}
                </p>
              ) : (
                <p className="mt-1 text-xs text-muted">
                  {c.capacity !== null
                    ? `${c.filledSpots} de ${c.capacity} vagas preenchidas`
                    : `${c.filledSpots} ${c.filledSpots === 1 ? "vaga preenchida" : "vagas preenchidas"}`}
                  {c.students.length > 0
                    ? ` · ${c.students.length} ${c.students.length === 1 ? "aluno" : "alunos"} na lista`
                    : ""}
                  {c.notes?.trim() ? ` · ${c.notes}` : ""}
                </p>
              )}
              {c.billing === "venue" &&
                (() => {
                  const summary = billingSummary(c.students, today, venue.classGraceDays);
                  return summary.text ? (
                    <p className={`mt-1 text-xs font-semibold ${summary.urgent ? "text-danger" : "text-amber-800"}`}>
                      {summary.text}
                    </p>
                  ) : null;
                })()}
              {!canEdit && c.billing === "venue" && (
                <div className="mt-3">
                  <Button
                    type="button"
                    variant="secondary"
                    onClick={() => {
                      setError(null);
                      setStudentsId(c.id);
                    }}
                  >
                    Alunos…
                  </Button>
                </div>
              )}
              {canEdit && (
                <div className="mt-3 flex flex-wrap gap-2">
                  <Button
                    type="button"
                    variant="primary"
                    disabled={pending}
                    onClick={() => {
                      setError(null);
                      setStudentsId(c.id);
                    }}
                  >
                    Alunos…
                  </Button>
                  <Button
                    type="button"
                    variant="secondary"
                    disabled={pending}
                    onClick={() => {
                      setError(null);
                      setConflict(null);
                      setNotice(null);
                      setEditingId(c.id);
                    }}
                  >
                    Editar…
                  </Button>
                  <Button
                    type="button"
                    variant="secondary"
                    disabled={pending}
                    onClick={() => setConfirmId(c.id)}
                  >
                    Encerrar…
                  </Button>
                </div>
              )}
            </li>
          ))}
        </ul>
      )}

      {canEdit && creating && (
        <Sheet
          onClose={() => {
            if (pending) return;
            setCreating(false);
            setConflict(null);
          }}
          title="Nova turma"
        >
          <form onSubmit={createClass} className="space-y-2.5" onChange={() => conflict && setConflict(null)}>
            <ClassFormFields
              fields={activeFields}
              coaches={coaches}
              times={times}
              initial={{
                fieldId: activeFields[0]?.id,
                start: defaultStart,
                end: defaultEnd,
                weekdays: [new Date().getDay()],
              }}
            />
            {conflict ? (
              <ConflictPanel
                conflict={conflict.data}
                className={String(conflict.fd.get("name") || "")}
                pending={pending}
                onSwap={() => undefined}
                onSaveAnyway={() => resolveConflict("create", { confirmConflicts: "true" })}
                onBack={() => setConflict(null)}
              />
            ) : (
              <Button type="submit" disabled={pending} className="w-full">
                {pending ? "Salvando…" : "Criar turma"}
              </Button>
            )}
          </form>
        </Sheet>
      )}

      {canEdit && editing && (
        <Sheet
          onClose={() => {
            if (pending) return;
            setEditingId(null);
            setConflict(null);
          }}
          title="Editar turma"
        >
          <form onSubmit={saveClass} className="space-y-2.5" onChange={() => conflict && setConflict(null)}>
            <ClassFormFields
              fields={activeFields}
              coaches={coaches}
              times={times}
              initial={{
                fieldId: editing.fieldId,
                name: editing.name,
                modality: editing.modality,
                coachId: editing.coachId ?? undefined,
                capacity: editing.capacity !== null ? String(editing.capacity) : undefined,
                filledSpots: String(editing.filledSpots),
                weekdays: editing.weekdays,
                start: minuteToTime(editing.startMinute),
                end: minuteToTime(editing.endMinute),
                notes: editing.notes ?? undefined,
                price: centsToInput(editing.hourlyPriceCents),
                billing: editing.billing,
              }}
            />
            {conflict ? (
              <ConflictPanel
                conflict={conflict.data}
                className={String(conflict.fd.get("name") || editing.name)}
                pending={pending}
                onSwap={() => conflict.data.swap && resolveConflict("edit", { swapWith: conflict.data.swap.classId })}
                onSaveAnyway={() => resolveConflict("edit", { confirmConflicts: "true" })}
                onBack={() => setConflict(null)}
              />
            ) : (
              <Button type="submit" disabled={pending} className="w-full">
                {pending ? "Salvando…" : "Salvar"}
              </Button>
            )}
          </form>
        </Sheet>
      )}

      {managing && managing.billing === "venue" && (
        <Sheet onClose={() => !pending && setStudentsId(null)} title={`Alunos · ${managing.name}`}>
          <ClassStudents
            slug={slug}
            className={managing.name}
            venueName={venue.name}
            students={managing.students}
            today={today}
            graceDays={venue.classGraceDays}
            canRegister={canRegisterPayments}
            canEdit={canEdit}
            actions={classStudentActions(slug, managing.id)}
          />
        </Sheet>
      )}

      {canEdit && managing && managing.billing === "coach" && (
        <Sheet onClose={() => !pending && setStudentsId(null)} title={`Alunos · ${managing.name}`}>
          <div className="space-y-3">
            <p className="text-xs text-muted">
              Lista opcional. As vagas preenchidas ({managing.filledSpots}
              {managing.capacity !== null ? `/${managing.capacity}` : ""}) são editadas na turma.
            </p>
            {managing.students.length === 0 ? (
              <p className="text-sm text-muted">Nenhum aluno na lista ainda.</p>
            ) : (
              <ul className="divide-y divide-line overflow-hidden rounded-xl border border-line bg-white/80">
                {managing.students.map((s) => (
                  <li key={s.id} className="flex items-center gap-2 px-3 py-2">
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-medium text-ink">
                        {s.name.trim() || "Sem nome"}
                      </p>
                      <p className="text-xs text-muted">{s.phone.trim() || "Sem telefone"}</p>
                    </div>
                    <Button
                      type="button"
                      variant="ghost"
                      className="text-danger"
                      disabled={pending}
                      onClick={() => removeStudent(s.id)}
                    >
                      Remover
                    </Button>
                  </li>
                ))}
              </ul>
            )}
            <form onSubmit={addStudent} className="space-y-2 border-t border-line pt-3">
              <CustomerFields
                key={managing.students.length}
                slug={slug}
                nameLabel="Nome (opcional)"
                nameField="name"
                phoneLabel="Telefone (opcional)"
                phoneField="phone"
              />
              <Button type="submit" disabled={pending} variant="secondary" className="w-full">
                {pending ? "Salvando…" : "Adicionar à lista"}
              </Button>
            </form>
          </div>
        </Sheet>
      )}

      {canEdit && managingCoaches && (
        <Sheet onClose={() => setManagingCoaches(false)} title="Professores">
          <CoachesManager slug={slug} coaches={coaches} />
        </Sheet>
      )}

      {canEdit && confirming && (
        <Sheet onClose={() => !pending && setConfirmId(null)} title="Encerrar turma">
          <p className="text-sm text-ink">
            Encerrar <span className="font-semibold">{confirming.name}</span>? Os horários futuros
            deixam de ser reservados na Agenda.
          </p>
          <div className="mt-4 flex gap-2">
            <Button
              type="button"
              variant="secondary"
              disabled={pending}
              onClick={() => setConfirmId(null)}
              className="flex-1"
            >
              Cancelar
            </Button>
            <Button
              type="button"
              disabled={pending}
              onClick={() => endClass(confirming.id)}
              className="flex-1"
            >
              Encerrar
            </Button>
          </div>
        </Sheet>
      )}
    </div>
  );
}
