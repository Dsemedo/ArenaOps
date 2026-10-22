"use client";

import { useEffect, useRef, useState, useTransition, type FormEvent } from "react";
import { Badge, Button, Input, Select } from "./ui";
import { Sheet, type FieldDTO } from "./admin-panels";
import { DatePickerPopover } from "./date-nav";
import { WhatsAppIcon } from "./whatsapp-icon";
import {
  createClosureAction,
  previewClosureAction,
  type ClosureAffectedBooking,
} from "@/lib/closure-actions";
import { CLOSURE_REASON_MAX } from "@/lib/closures";
import { formatCompactDateLabel, generateTimeOptions, minuteToTime } from "@/lib/time";
import { whatsappHref } from "@/lib/whatsapp";

export type ClosureDTO = {
  id: string;
  startDate: string;
  endDate: string;
  startMinute: number | null;
  endMinute: number | null;
  fieldIds: string[];
  reason: string | null;
};

const FAILED = "Não foi possível falar com o servidor. Verifique a conexão e tente de novo.";

/** Campo de data em dd/mm/aaaa com o calendário do app (o nativo segue o idioma do navegador). */
function DateField({
  label,
  value,
  today,
  minDate,
  onChange,
}: {
  label: string;
  value: string;
  today: string;
  minDate: string;
  onChange: (dateISO: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const popoverRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    function onPointerDown(e: PointerEvent) {
      const target = e.target as Node;
      if (triggerRef.current?.contains(target) || popoverRef.current?.contains(target)) return;
      setOpen(false);
    }
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") setOpen(false);
    }
    document.addEventListener("pointerdown", onPointerDown);
    window.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      window.removeEventListener("keydown", onKey);
    };
  }, [open]);

  return (
    <div className="space-y-1.5">
      <span className="block text-sm font-medium text-ink">{label}</span>
      <button
        ref={triggerRef}
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        aria-haspopup="dialog"
        aria-label={`${label}: ${value.split("-").reverse().join("/")}`}
        className="w-full rounded-xl border border-line bg-white px-3.5 py-2.5 text-left text-sm tabular-nums text-ink outline-none transition hover:border-turf/40 focus:border-turf focus:ring-2 focus:ring-turf/20 disabled:opacity-60"
      >
        {value.split("-").reverse().join("/")}
      </button>
      {open && (
        <DatePickerPopover
          popoverRef={popoverRef}
          anchorRef={triggerRef}
          selected={value}
          today={today}
          minDate={minDate}
          onSelect={(d) => {
            setOpen(false);
            onChange(d);
          }}
          onClose={() => setOpen(false)}
        />
      )}
    </div>
  );
}

export function ClosureSheet({
  slug,
  venueName,
  today,
  defaultDate,
  openHour,
  closeHour,
  fields,
  onClose,
}: {
  slug: string;
  venueName: string;
  today: string;
  defaultDate: string;
  openHour: number;
  closeHour: number;
  fields: FieldDTO[];
  onClose: () => void;
}) {
  const initialDate = defaultDate < today ? today : defaultDate;
  const [startDate, setStartDate] = useState(initialDate);
  const [endDate, setEndDate] = useState(initialDate);
  const [allDay, setAllDay] = useState(true);
  const [startTime, setStartTime] = useState(minuteToTime(openHour * 60));
  const [endTime, setEndTime] = useState(minuteToTime(closeHour * 60));
  const [allFields, setAllFields] = useState(true);
  const [fieldIds, setFieldIds] = useState<string[]>([]);
  const [reason, setReason] = useState("");
  const [affected, setAffected] = useState<ClosureAffectedBooking[] | null>(null);
  const [cancelAffected, setCancelAffected] = useState<boolean | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  const timeOptions = generateTimeOptions(openHour, closeHour, 15);
  const activeFields = fields.filter((f) => f.active).sort((a, b) => a.sortOrder - b.sortOrder);

  function formData(extra?: { seen: string[]; cancel: boolean }) {
    const fd = new FormData();
    fd.set("startDate", startDate);
    fd.set("endDate", endDate);
    if (allDay) fd.set("allDay", "on");
    else {
      fd.set("startTime", startTime);
      fd.set("endTime", endTime);
    }
    if (allFields) fd.set("allFields", "on");
    else for (const id of fieldIds) fd.append("fieldId", id);
    fd.set("reason", reason);
    if (extra) {
      for (const id of extra.seen) fd.append("seenBookingId", id);
      if (extra.cancel) fd.set("cancelAffected", "on");
    }
    return fd;
  }

  function changeForm() {
    setAffected(null);
    setCancelAffected(null);
    setError(null);
  }

  function save(seen: string[], cancel: boolean) {
    startTransition(async () => {
      try {
        const result = await createClosureAction(slug, formData({ seen, cancel }));
        if (result.ok) {
          onClose();
          return;
        }
        setError(result.error);
        if ("review" in result && result.review) {
          const fresh = await previewClosureAction(slug, formData());
          if (fresh.ok) {
            setAffected(fresh.affected);
            setCancelAffected(null);
          }
        }
      } catch {
        setError(FAILED);
      }
    });
  }

  function onContinue(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setError(null);
    if (affected) {
      if (affected.length > 0 && cancelAffected === null) {
        setError("Escolha o que fazer com as reservas desse período.");
        return;
      }
      save(
        affected.map((b) => b.id),
        cancelAffected === true,
      );
      return;
    }
    startTransition(async () => {
      try {
        const result = await previewClosureAction(slug, formData());
        if (!result.ok) {
          setError(result.error);
          return;
        }
        setAffected(result.affected);
      } catch {
        setError(FAILED);
      }
    });
  }

  const reviewing = affected !== null;

  return (
    <Sheet title="Fechar agenda" onClose={() => !pending && onClose()}>
      <form onSubmit={onContinue} className="space-y-4">
        <fieldset disabled={pending || reviewing} className="space-y-4">
          <div className="grid grid-cols-2 gap-3">
            <DateField
              label="De"
              value={startDate}
              today={today}
              minDate={today}
              onChange={(d) => {
                setStartDate(d);
                if (endDate < d) setEndDate(d);
                changeForm();
              }}
            />
            <DateField
              label="Até"
              value={endDate}
              today={today}
              minDate={startDate}
              onChange={(d) => {
                setEndDate(d);
                changeForm();
              }}
            />
          </div>

          <div className="space-y-2">
            <p className="text-sm font-medium text-ink">Período</p>
            <div className="grid grid-cols-2 gap-2">
              {[
                { value: true, label: "Dia inteiro" },
                { value: false, label: "Só um horário" },
              ].map((option) => (
                <button
                  key={option.label}
                  type="button"
                  aria-pressed={allDay === option.value}
                  onClick={() => {
                    setAllDay(option.value);
                    changeForm();
                  }}
                  className={`rounded-xl border px-3 py-2.5 text-sm font-semibold transition ${
                    allDay === option.value
                      ? "border-turf bg-turf text-on-turf"
                      : "border-line bg-white text-ink hover:border-turf/40"
                  }`}
                >
                  {option.label}
                </button>
              ))}
            </div>
            {!allDay && (
              <div className="grid grid-cols-2 gap-3">
                <Select
                  label="Das"
                  value={startTime}
                  onChange={(e) => {
                    setStartTime(e.target.value);
                    changeForm();
                  }}
                >
                  {timeOptions.slice(0, -1).map((t) => (
                    <option key={t} value={t}>
                      {t}
                    </option>
                  ))}
                </Select>
                <Select
                  label="Até"
                  value={endTime}
                  onChange={(e) => {
                    setEndTime(e.target.value);
                    changeForm();
                  }}
                >
                  {timeOptions.slice(1).map((t) => (
                    <option key={t} value={t}>
                      {t}
                    </option>
                  ))}
                </Select>
              </div>
            )}
          </div>

          <div className="space-y-2">
            <p className="text-sm font-medium text-ink">Espaços</p>
            <label className="flex items-center gap-2.5 text-sm text-ink">
              <input
                type="checkbox"
                checked={allFields}
                onChange={(e) => {
                  setAllFields(e.target.checked);
                  changeForm();
                }}
                className="h-4 w-4 accent-turf"
              />
              Todos os espaços
            </label>
            {!allFields && (
              <div className="grid grid-cols-2 gap-2 rounded-xl border border-line bg-white/70 p-2.5">
                {activeFields.map((f) => (
                  <label key={f.id} className="flex items-center gap-2 text-sm text-ink">
                    <input
                      type="checkbox"
                      checked={fieldIds.includes(f.id)}
                      onChange={(e) => {
                        setFieldIds((list) =>
                          e.target.checked ? [...list, f.id] : list.filter((id) => id !== f.id),
                        );
                        changeForm();
                      }}
                      className="h-4 w-4 accent-turf"
                    />
                    <span className="truncate">{f.name}</span>
                  </label>
                ))}
              </div>
            )}
          </div>

          <Input
            label="Motivo (só o painel vê)"
            value={reason}
            maxLength={CLOSURE_REASON_MAX}
            placeholder="Ex: Feriado, manutenção do gramado"
            onChange={(e) => {
              setReason(e.target.value);
              changeForm();
            }}
          />
        </fieldset>

        {affected !== null && (
          <div className="space-y-3 rounded-xl border border-line bg-white/80 p-3">
            {affected.length === 0 ? (
              <p className="text-sm text-ink">Nenhuma reserva nesse período.</p>
            ) : (
              <>
                <p className="text-sm font-semibold text-ink">
                  {affected.length === 1
                    ? "1 reserva cai nesse período"
                    : `${affected.length} reservas caem nesse período`}
                </p>
                <ul className="max-h-60 space-y-1.5 overflow-y-auto">
                  {affected.map((b) => {
                    const range = `${minuteToTime(b.startMinute)}–${minuteToTime(b.endMinute)}`;
                    const href = whatsappHref(
                      b.customerPhone,
                      `Olá ${b.responsibleName}! Aqui é da ${venueName}. A agenda vai estar fechada em ${formatCompactDateLabel(b.date)}, no seu horário (${range}). Vamos remarcar?`,
                    );
                    return (
                      <li
                        key={b.id}
                        className="flex items-center gap-2 rounded-lg border border-line bg-white px-2.5 py-2"
                      >
                        <span className="min-w-0 flex-1">
                          <span className="flex flex-wrap items-center gap-1.5 text-sm font-semibold text-ink">
                            {b.responsibleName}
                            {b.recurrence === "weekly" && <Badge tone="lime">Mensalista</Badge>}
                            {b.recurrence === "class" && <Badge tone="lime">Turma</Badge>}
                            {b.source === "public" && <Badge>Link</Badge>}
                          </span>
                          <span className="block text-xs tabular-nums text-muted">
                            {formatCompactDateLabel(b.date)} · {range} · {b.fieldName}
                          </span>
                        </span>
                        {href && (
                          <a
                            href={href}
                            target="_blank"
                            rel="noopener noreferrer"
                            aria-label={`WhatsApp ${b.responsibleName}`}
                            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-lime text-turf-deep"
                          >
                            <WhatsAppIcon className="h-4 w-4" />
                          </a>
                        )}
                      </li>
                    );
                  })}
                </ul>
                <div className="space-y-1.5">
                  {[
                    { value: true, label: "Cancelar essas reservas junto" },
                    { value: false, label: "Manter as reservas (continuam valendo)" },
                  ].map((option) => (
                    <label key={option.label} className="flex items-center gap-2.5 text-sm text-ink">
                      <input
                        type="radio"
                        name="cancelChoice"
                        checked={cancelAffected === option.value}
                        onChange={() => {
                          setCancelAffected(option.value);
                          setError(null);
                        }}
                        className="h-4 w-4 accent-turf"
                      />
                      {option.label}
                    </label>
                  ))}
                </div>
              </>
            )}
            <p className="text-xs text-muted">
              Mensalistas e turmas não entram nos horários fechados. Reservas canceladas não voltam se
              você reabrir depois.
            </p>
          </div>
        )}

        {error && <p className="rounded-xl bg-danger/10 px-3 py-2 text-sm text-danger">{error}</p>}

        <div className="flex gap-2">
          {reviewing && (
            <Button type="button" variant="secondary" className="flex-1" disabled={pending} onClick={changeForm}>
              Voltar
            </Button>
          )}
          <Button type="submit" className="flex-1" disabled={pending}>
            {pending ? "Aguarde…" : reviewing ? "Fechar agenda" : "Continuar"}
          </Button>
        </div>
      </form>
    </Sheet>
  );
}
