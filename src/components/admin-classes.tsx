"use client";

import { FormEvent, useMemo, useState, useTransition } from "react";
import {
  addClassStudentAction,
  createClassGroupAction,
  endClassGroupAction,
  removeClassStudentAction,
  updateClassGroupAction,
} from "@/lib/class-actions";
import { CLASS_MODALITIES, CLASS_MODALITY_LABEL } from "@/lib/class-modality";
import {
  generateTimeOptions,
  minuteToTime,
  timeToMinute,
  weekdayName,
} from "@/lib/time";
import { centsToInput, formatBRL, parseBRLToCents, priceForDuration } from "@/lib/money";
import { Button, Input, Select } from "./ui";
import { PhoneInput } from "./phone-input";
import { Sheet } from "./admin-panels";
import type { FieldDTO, VenueDTO } from "./admin-panels";

const WEEKDAY_ORDER = [1, 2, 3, 4, 5, 6, 0];

export type ClassStudentDTO = {
  id: string;
  name: string;
  phone: string;
};

export type ClassGroupDTO = {
  id: string;
  fieldId: string;
  fieldName: string;
  name: string;
  modality: string;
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
  students: ClassStudentDTO[];
};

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
  times,
  initial,
}: {
  fields: FieldDTO[];
  times: string[];
  initial?: Partial<{
    fieldId: string;
    name: string;
    modality: string;
    coachName: string;
    coachPhone: string;
    capacity: string;
    filledSpots: string;
    weekdays: number[];
    start: string;
    end: string;
    notes: string;
    price: string;
  }>;
}) {
  const selectedDays = new Set(initial?.weekdays ?? [new Date().getDay()]);
  const [startStr, setStartStr] = useState(initial?.start ?? times[0]);
  const [endStr, setEndStr] = useState(initial?.end ?? times[0]);
  const [priceStr, setPriceStr] = useState(initial?.price ?? "");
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
      <Input label="Professor (opcional)" name="coachName" defaultValue={initial?.coachName} />
      <PhoneInput label="Telefone do professor" name="coachPhone" defaultValue={initial?.coachPhone} />
      <div className="grid grid-cols-2 gap-2">
        <Input
          label="Capacidade"
          name="capacity"
          type="number"
          min={1}
          max={200}
          defaultValue={initial?.capacity}
        />
        <Input
          label="Vagas preenchidas"
          name="filledSpots"
          type="number"
          min={0}
          max={200}
          defaultValue={initial?.filledSpots ?? "0"}
        />
      </div>
      <Input label="Observações" name="notes" defaultValue={initial?.notes} />
    </>
  );
}

export function AdminClassesPanel({
  classes,
  slug,
  fields,
  venue,
  canEdit = false,
}: {
  classes: ClassGroupDTO[];
  slug: string;
  fields: FieldDTO[];
  venue: VenueDTO;
  canEdit?: boolean;
}) {
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const [creating, setCreating] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [studentsId, setStudentsId] = useState<string | null>(null);
  const [confirmId, setConfirmId] = useState<string | null>(null);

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
          a.startMinute - b.startMinute ||
          a.name.localeCompare(b.name, "pt-BR"),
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

  function createClass(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const fd = new FormData(e.currentTarget);
    withMinutes(fd);
    setError(null);
    startTransition(async () => {
      const result = await createClassGroupAction(slug, fd);
      if (!result.ok) {
        setError(result.error);
        return;
      }
      setCreating(false);
    });
  }

  function saveClass(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!editing) return;
    const fd = new FormData(e.currentTarget);
    fd.set("classId", editing.id);
    withMinutes(fd);
    setError(null);
    startTransition(async () => {
      const result = await updateClassGroupAction(slug, fd);
      if (!result.ok) {
        setError(result.error);
        return;
      }
      setEditingId(null);
    });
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
          <Button
            type="button"
            variant="lime"
            disabled={pending || activeFields.length === 0}
            onClick={() => {
              setError(null);
              setCreating(true);
            }}
          >
            + Turma
          </Button>
        ) : null}
      </div>

      {error && (
        <p className="rounded-xl bg-danger/10 px-3 py-2 text-sm text-danger" role="alert">
          {error}
        </p>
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
              <p className="mt-1 text-xs text-muted">
                {c.capacity !== null
                  ? `${c.filledSpots} de ${c.capacity} vagas preenchidas`
                  : `${c.filledSpots} ${c.filledSpots === 1 ? "vaga preenchida" : "vagas preenchidas"}`}
                {c.students.length > 0
                  ? ` · ${c.students.length} ${c.students.length === 1 ? "aluno" : "alunos"} na lista`
                  : ""}
                {c.notes?.trim() ? ` · ${c.notes}` : ""}
              </p>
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
        <Sheet onClose={() => !pending && setCreating(false)} title="Nova turma">
          <form onSubmit={createClass} className="space-y-2.5">
            <ClassFormFields
              fields={activeFields}
              times={times}
              initial={{
                fieldId: activeFields[0]?.id,
                start: defaultStart,
                end: defaultEnd,
                weekdays: [new Date().getDay()],
              }}
            />
            <Button type="submit" disabled={pending} className="w-full">
              {pending ? "Salvando…" : "Criar turma"}
            </Button>
          </form>
        </Sheet>
      )}

      {canEdit && editing && (
        <Sheet onClose={() => !pending && setEditingId(null)} title="Editar turma">
          <form onSubmit={saveClass} className="space-y-2.5">
            <ClassFormFields
              fields={activeFields}
              times={times}
              initial={{
                fieldId: editing.fieldId,
                name: editing.name,
                modality: editing.modality,
                coachName: editing.coachName ?? undefined,
                coachPhone: editing.coachPhone ?? undefined,
                capacity: editing.capacity !== null ? String(editing.capacity) : undefined,
                filledSpots: String(editing.filledSpots),
                weekdays: editing.weekdays,
                start: minuteToTime(editing.startMinute),
                end: minuteToTime(editing.endMinute),
                notes: editing.notes ?? undefined,
                price: centsToInput(editing.hourlyPriceCents),
              }}
            />
            <Button type="submit" disabled={pending} className="w-full">
              {pending ? "Salvando…" : "Salvar"}
            </Button>
          </form>
        </Sheet>
      )}

      {canEdit && managing && (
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
              <Input label="Nome (opcional)" name="name" />
              <PhoneInput label="Telefone (opcional)" name="phone" />
              <Button type="submit" disabled={pending} variant="secondary" className="w-full">
                {pending ? "Salvando…" : "Adicionar à lista"}
              </Button>
            </form>
          </div>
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
