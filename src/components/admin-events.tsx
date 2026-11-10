"use client";

import { useEffect, useMemo, useState, useTransition, type FormEvent } from "react";
import { Badge, Button, Input, Select, Textarea } from "./ui";
import { CustomerFields } from "./customer-fields";
import { DateField } from "./date-field";
import { WhatsAppIcon } from "./whatsapp-icon";
import { Sheet, type FieldDTO, type VenueDTO } from "./admin-panels";
import { cancelEventAction, createEventAction, updateEventAction } from "@/lib/event-actions";
import { centsToInput, formatBRL } from "@/lib/money";
import { PAYMENT_METHODS, paymentMethodLabel } from "@/lib/payment";
import { formatDateLabel, generateTimeOptions, minuteToTime, timeToMinute } from "@/lib/time";
import { whatsappHref } from "@/lib/whatsapp";

export type EventDTO = {
  id: string;
  name: string;
  responsibleName: string;
  customerPhone: string;
  date: string;
  startMinute: number;
  endMinute: number;
  priceCents: number | null;
  paymentMethod: string;
  notes: string | null;
  fieldIds: string[];
};

const FAILED = "Não foi possível falar com o servidor. Verifique a conexão e tente de novo.";

function EventForm({
  slug,
  venue,
  fields,
  today,
  event,
  onDone,
}: {
  slug: string;
  venue: VenueDTO;
  fields: FieldDTO[];
  today: string;
  event: EventDTO | null;
  onDone: () => void;
}) {
  const [date, setDate] = useState(event?.date ?? today);
  const [fieldIds, setFieldIds] = useState<string[]>(event?.fieldIds ?? []);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const times = useMemo(
    () => generateTimeOptions(venue.openHour, venue.closeHour, 15),
    [venue.openHour, venue.closeHour],
  );

  function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setError(null);
    const fd = new FormData(e.currentTarget);
    fd.set("date", date);
    fd.set("startMinute", String(timeToMinute(String(fd.get("startTime") || "00:00"))));
    fd.set("endMinute", String(timeToMinute(String(fd.get("endTime") || "00:00"))));
    fd.delete("startTime");
    fd.delete("endTime");
    fd.delete("fieldId");
    for (const id of fieldIds) fd.append("fieldId", id);
    if (event) fd.set("eventId", event.id);
    startTransition(async () => {
      try {
        const result = event ? await updateEventAction(slug, fd) : await createEventAction(slug, fd);
        if (!result.ok) {
          setError(result.error);
          return;
        }
        onDone();
      } catch {
        setError(FAILED);
      }
    });
  }

  return (
    <Sheet title={event ? "Editar evento" : "Novo evento"} onClose={() => !pending && onDone()}>
      <form onSubmit={onSubmit} className="space-y-3">
        <Input
          label="Nome do evento"
          name="name"
          required
          maxLength={80}
          placeholder="Ex: Aniversário do Pedro"
          defaultValue={event?.name}
        />
        <CustomerFields
          slug={slug}
          nameLabel="Responsável"
          nameRequired
          nameMaxLength={120}
          defaultName={event?.responsibleName}
          phoneLabel="WhatsApp"
          phoneRequired
          defaultPhone={event?.customerPhone}
          className="space-y-3"
          fieldsClassName="grid gap-3 sm:grid-cols-2"
        />

        <DateField label="Data" value={date} today={today} minDate={today} onChange={setDate} />
        <div className="grid grid-cols-2 gap-3">
          <Select
            label="Início"
            name="startTime"
            required
            defaultValue={minuteToTime(event?.startMinute ?? venue.openHour * 60)}
          >
            {times.slice(0, -1).map((t) => (
              <option key={t} value={t}>
                {t}
              </option>
            ))}
          </Select>
          <Select
            label="Fim"
            name="endTime"
            required
            defaultValue={minuteToTime(event?.endMinute ?? Math.min(venue.openHour * 60 + 240, venue.closeHour * 60))}
          >
            {times.slice(1).map((t) => (
              <option key={t} value={t}>
                {t}
              </option>
            ))}
          </Select>
        </div>

        <fieldset className="space-y-2">
          <legend className="text-sm font-medium text-ink">
            Espaços
            <span className="ml-0.5 text-danger" aria-hidden>
              *
            </span>
          </legend>
          <div className="grid grid-cols-2 gap-2 rounded-xl border border-line bg-white/70 p-2.5">
            {fields.map((f) => (
              <label key={f.id} className="flex items-center gap-2 text-sm text-ink">
                <input
                  type="checkbox"
                  checked={fieldIds.includes(f.id)}
                  onChange={(e) =>
                    setFieldIds((list) =>
                      e.target.checked ? [...list, f.id] : list.filter((id) => id !== f.id),
                    )
                  }
                  className="h-4 w-4 accent-turf"
                />
                <span className="truncate">{f.name}</span>
              </label>
            ))}
          </div>
        </fieldset>

        <div className="grid grid-cols-2 gap-3">
          <Input
            label="Valor total (R$)"
            name="price"
            inputMode="decimal"
            placeholder="Ex: 900"
            hint="Vazio = a combinar"
            defaultValue={centsToInput(event?.priceCents ?? null)}
          />
          <Select label="Pagamento" name="paymentMethod" defaultValue={event?.paymentMethod ?? "unpaid"}>
            {PAYMENT_METHODS.map((m) => (
              <option key={m.value} value={m.value}>
                {m.label}
              </option>
            ))}
          </Select>
        </div>
        <Textarea label="Observações" name="notes" maxLength={500} rows={2} defaultValue={event?.notes ?? ""} />

        {error && <p className="rounded-xl bg-danger/10 px-3 py-2 text-sm text-danger">{error}</p>}
        <Button type="submit" className="w-full" disabled={pending || fieldIds.length === 0}>
          {pending ? "Salvando…" : event ? "Salvar evento" : "Criar evento"}
        </Button>
      </form>
    </Sheet>
  );
}

function EventCard({
  event,
  fieldNames,
  venueName,
  canEdit,
  highlighted,
  onEdit,
  onCancel,
}: {
  event: EventDTO;
  fieldNames: Map<string, string>;
  venueName: string;
  canEdit: boolean;
  highlighted: boolean;
  onEdit?: () => void;
  onCancel?: () => void;
}) {
  const range = `${minuteToTime(event.startMinute)}–${minuteToTime(event.endMinute)}`;
  const href = whatsappHref(
    event.customerPhone,
    `Olá ${event.responsibleName}! Aqui é da ${venueName} — sobre o evento "${event.name}" em ${formatDateLabel(event.date)}, ${range}.`,
  );
  return (
    <li
      id={`evento-${event.id}`}
      className={`rounded-2xl border bg-white/70 p-4 transition ${
        highlighted ? "border-turf ring-2 ring-turf/20" : "border-line"
      }`}
    >
      <div className="flex flex-wrap items-center gap-2">
        <p className="font-display text-base font-bold text-ink">{event.name}</p>
        <Badge tone="lime">Evento</Badge>
      </div>
      <p className="mt-1 text-sm text-ink">
        {formatDateLabel(event.date)} · <span className="tabular-nums">{range}</span>
      </p>
      <p className="mt-0.5 text-sm text-muted">
        {[...fieldNames.keys()]
          .filter((id) => event.fieldIds.includes(id))
          .map((id) => fieldNames.get(id))
          .join(", ") || "Sem espaço"}
      </p>
      <p className="mt-1 text-sm text-ink">
        {event.priceCents !== null ? (
          <>
            <span className="font-semibold tabular-nums">{formatBRL(event.priceCents)}</span>
            <span className="text-muted"> · {paymentMethodLabel(event.paymentMethod)}</span>
          </>
        ) : (
          <span className="text-muted">Valor a combinar</span>
        )}
      </p>
      <div className="mt-2 flex items-center gap-2">
        <p className="min-w-0 flex-1 truncate text-xs text-muted">
          {event.responsibleName} · {event.customerPhone}
          {event.notes?.trim() ? ` · ${event.notes}` : ""}
        </p>
        {href && (
          <a
            href={href}
            target="_blank"
            rel="noopener noreferrer"
            aria-label={`WhatsApp ${event.responsibleName}`}
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-lime text-turf-deep"
          >
            <WhatsAppIcon className="h-4 w-4" />
          </a>
        )}
      </div>
      {canEdit && onEdit && onCancel && (
        <div className="mt-3 flex flex-wrap gap-2">
          <Button type="button" variant="secondary" onClick={onEdit}>
            Editar…
          </Button>
          <Button type="button" variant="ghost" className="text-danger hover:bg-danger/10" onClick={onCancel}>
            Cancelar evento…
          </Button>
        </div>
      )}
    </li>
  );
}

export function AdminEventsPanel({
  events,
  slug,
  fields,
  venue,
  today,
  canEdit = false,
  focusEventId = null,
}: {
  events: EventDTO[];
  slug: string;
  fields: FieldDTO[];
  venue: VenueDTO;
  today: string;
  canEdit?: boolean;
  /** Evento aberto a partir da Agenda */
  focusEventId?: string | null;
}) {
  const [editing, setEditing] = useState<EventDTO | "new" | null>(null);
  const [cancelling, setCancelling] = useState<EventDTO | null>(null);
  const [showPast, setShowPast] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  const activeFields = useMemo(
    () => fields.filter((f) => f.active).sort((a, b) => a.sortOrder - b.sortOrder),
    [fields],
  );
  /** Na ordem dos espaços em Ajustes. */
  const fieldNames = useMemo(
    () => new Map([...fields].sort((a, b) => a.sortOrder - b.sortOrder).map((f) => [f.id, f.name])),
    [fields],
  );
  const upcoming = events.filter((e) => e.date >= today);
  const past = events.filter((e) => e.date < today).reverse();

  useEffect(() => {
    if (!focusEventId) return;
    if (past.some((e) => e.id === focusEventId)) setShowPast(true);
    requestAnimationFrame(() =>
      document.getElementById(`evento-${focusEventId}`)?.scrollIntoView({ behavior: "smooth", block: "center" }),
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [focusEventId]);

  function confirmCancel(event: EventDTO) {
    setError(null);
    startTransition(async () => {
      try {
        const result = await cancelEventAction(slug, event.id);
        if (!result.ok) {
          setError(result.error);
          return;
        }
        setCancelling(null);
      } catch {
        setError(FAILED);
      }
    });
  }

  return (
    <div className="space-y-4 animate-fade-up" style={{ animationDelay: "60ms" }}>
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h2 className="font-display text-xl font-bold text-ink">Eventos</h2>
          <p className="mt-0.5 text-sm text-muted">
            {upcoming.length === 0
              ? "Nenhum evento marcado"
              : `${upcoming.length} ${upcoming.length === 1 ? "evento marcado" : "eventos marcados"}`}
          </p>
        </div>
        {canEdit && (
          <Button
            type="button"
            variant="lime"
            disabled={activeFields.length === 0}
            onClick={() => {
              setError(null);
              setEditing("new");
            }}
          >
            + Evento
          </Button>
        )}
      </div>

      {error && (
        <p className="rounded-xl bg-danger/10 px-3 py-2 text-sm text-danger" role="alert">
          {error}
        </p>
      )}

      {upcoming.length === 0 ? (
        <p className="rounded-2xl border border-dashed border-line bg-white/50 p-6 text-center text-sm text-muted">
          {canEdit ? "Use “+ Evento” para marcar um aniversário, confraternização ou locação." : "Nenhum evento marcado."}
        </p>
      ) : (
        <ul className="space-y-3">
          {upcoming.map((e) => (
            <EventCard
              key={e.id}
              event={e}
              fieldNames={fieldNames}
              venueName={venue.name}
              canEdit={canEdit}
              highlighted={e.id === focusEventId}
              onEdit={() => {
                setError(null);
                setEditing(e);
              }}
              onCancel={() => setCancelling(e)}
            />
          ))}
        </ul>
      )}

      {past.length > 0 && (
        <div className="space-y-3">
          <button
            type="button"
            onClick={() => setShowPast((v) => !v)}
            aria-expanded={showPast}
            className="text-sm font-semibold text-turf hover:underline"
          >
            {showPast ? "Esconder eventos passados" : `Ver eventos passados (${past.length})`}
          </button>
          {showPast && (
            <ul className="space-y-3 opacity-80">
              {past.map((e) => (
                <EventCard
                  key={e.id}
                  event={e}
                  fieldNames={fieldNames}
                  venueName={venue.name}
                  canEdit={false}
                  highlighted={e.id === focusEventId}
                />
              ))}
            </ul>
          )}
        </div>
      )}

      {canEdit && editing && (
        <EventForm
          slug={slug}
          venue={venue}
          fields={activeFields}
          today={today}
          event={editing === "new" ? null : editing}
          onDone={() => setEditing(null)}
        />
      )}

      {canEdit && cancelling && (
        <Sheet title="Cancelar evento" onClose={() => !pending && setCancelling(null)}>
          <p className="text-sm text-ink">
            Cancelar <span className="font-semibold">{cancelling.name}</span> em{" "}
            {formatDateLabel(cancelling.date)}? Todos os espaços do evento ficam livres na Agenda.
          </p>
          <div className="mt-4 flex gap-2">
            <Button
              type="button"
              variant="secondary"
              className="flex-1"
              disabled={pending}
              onClick={() => setCancelling(null)}
            >
              Voltar
            </Button>
            <Button
              type="button"
              variant="danger"
              className="flex-1"
              disabled={pending}
              onClick={() => confirmCancel(cancelling)}
            >
              {pending ? "Cancelando…" : "Cancelar evento"}
            </Button>
          </div>
        </Sheet>
      )}
    </div>
  );
}
