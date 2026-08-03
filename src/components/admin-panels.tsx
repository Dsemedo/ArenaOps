"use client";

import { useMemo, useState, useTransition } from "react";
import Link from "next/link";
import { Badge, Button, Input, Select, Textarea } from "./ui";
import { minuteToTime, generateTimeOptions, computeFreeGaps } from "@/lib/time";
import {
  addFieldAction,
  cancelBookingAction,
  createBookingAction,
  deleteFieldAction,
  renameFieldAction,
  toggleFieldActiveAction,
  updateVenueSettingsAction,
} from "@/lib/actions";

export type FieldDTO = {
  id: string;
  name: string;
  sortOrder: number;
  active: boolean;
};

export type BookingDTO = {
  id: string;
  fieldId: string;
  date: string;
  startMinute: number;
  endMinute: number;
  customerName: string | null;
  responsibleName: string;
  customerPhone: string;
  notes: string | null;
  status: string;
  recurrence: string;
  seriesId: string | null;
  fieldName?: string;
};

export type VenueDTO = {
  id: string;
  name: string;
  slug: string;
  phone: string | null;
  address: string | null;
  openHour: number;
  closeHour: number;
  slotMinutes: number;
};

function MensalistaTag() {
  return <Badge tone="lime">Mensalista</Badge>;
}

function BookingTitle({ b }: { b: BookingDTO }) {
  return (
    <span className="font-medium text-ink">
      {b.customerName || b.responsibleName}
    </span>
  );
}

/* ───────── Day Summary (grouped by field) ───────── */

export function AdminDaySummary({
  fields,
  bookings,
  slug,
  date,
}: {
  fields: FieldDTO[];
  bookings: BookingDTO[];
  slug: string;
  date: string;
}) {
  const [selected, setSelected] = useState<BookingDTO | null>(null);
  const activeFields = fields.filter((f) => f.active).sort((a, b) => a.sortOrder - b.sortOrder);
  const confirmed = bookings.filter((b) => b.status === "confirmed");

  return (
    <div className="space-y-5 animate-fade-up" style={{ animationDelay: "60ms" }}>
      <div className="flex items-end justify-between gap-3">
        <div>
          <h2 className="font-display text-xl font-bold text-ink">Resumo do dia</h2>
          <p className="text-sm text-muted">
            {confirmed.length} {confirmed.length === 1 ? "marcação" : "marcações"} confirmadas
          </p>
        </div>
        <Link
          href={`/a/${slug}/admin?tab=agenda&date=${date}`}
          className="text-sm font-semibold text-turf hover:underline"
        >
          Ver agenda →
        </Link>
      </div>

      {activeFields.length === 0 && (
        <p className="rounded-2xl border border-dashed border-line bg-white/50 p-6 text-center text-muted">
          Nenhum campo ativo.
        </p>
      )}

      {activeFields.map((field) => {
        const fieldBookings = confirmed
          .filter((b) => b.fieldId === field.id)
          .sort((a, b) => a.startMinute - b.startMinute);

        return (
          <section
            key={field.id}
            className="overflow-hidden rounded-2xl border border-line bg-white/60"
          >
            <header className="flex items-center gap-2 border-b border-line bg-white/80 px-4 py-3">
              <span className="h-2.5 w-2.5 rounded-full bg-lime" aria-hidden />
              <h3 className="font-display text-base font-bold text-ink">{field.name}</h3>
              <span className="ml-auto text-xs font-medium text-muted">
                {fieldBookings.length} {fieldBookings.length === 1 ? "jogo" : "jogos"}
              </span>
            </header>

            {fieldBookings.length === 0 ? (
              <p className="px-4 py-5 text-sm text-muted">Livre o dia todo.</p>
            ) : (
              <ul className="divide-y divide-line/80">
                {fieldBookings.map((b) => (
                  <li key={b.id}>
                    <button
                      type="button"
                      onClick={() => setSelected(b)}
                      className="flex w-full items-center gap-3 px-4 py-3 text-left transition hover:bg-lime-soft/40"
                    >
                      <span className="w-[5.5rem] shrink-0 font-sans text-sm font-semibold tabular-nums text-turf">
                        {minuteToTime(b.startMinute)}–{minuteToTime(b.endMinute)}
                      </span>
                      <span className="min-w-0 flex-1 truncate text-sm">
                        <BookingTitle b={b} />
                        {b.customerName && (
                          <span className="block truncate text-xs text-muted">
                            Resp.: {b.responsibleName}
                          </span>
                        )}
                      </span>
                      {b.recurrence === "weekly" && <MensalistaTag />}
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </section>
        );
      })}

      {selected && (
        <BookingDetailSheet
          booking={selected}
          slug={slug}
          onClose={() => setSelected(null)}
        />
      )}
    </div>
  );
}

/* ───────── Agenda / Schedule ───────── */

export function AdminSchedule({
  fields,
  bookings,
  venue,
  slug,
  date,
}: {
  fields: FieldDTO[];
  bookings: BookingDTO[];
  venue: VenueDTO;
  slug: string;
  date: string;
}) {
  const [fieldFilter, setFieldFilter] = useState<string>("all");
  const [showForm, setShowForm] = useState(false);
  const [prefill, setPrefill] = useState<{
    fieldId?: string;
    startMinute?: number;
    endMinute?: number;
  }>({});
  const [selected, setSelected] = useState<BookingDTO | null>(null);

  const activeFields = fields.filter((f) => f.active).sort((a, b) => a.sortOrder - b.sortOrder);
  const confirmed = bookings.filter((b) => b.status === "confirmed");
  const openM = venue.openHour * 60;
  const closeM = venue.closeHour * 60;

  const visibleFields =
    fieldFilter === "all" ? activeFields : activeFields.filter((f) => f.id === fieldFilter);

  function openMarcar(opts?: { fieldId?: string; startMinute?: number; endMinute?: number }) {
    setPrefill(opts || {});
    setShowForm(true);
  }

  return (
    <div className="space-y-4 animate-fade-up" style={{ animationDelay: "60ms" }}>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="font-display text-xl font-bold text-ink">Agenda</h2>
          <p className="text-sm text-muted">Linha do tempo por campo</p>
        </div>
        <Button type="button" onClick={() => openMarcar()} variant="lime">
          + Marcar
        </Button>
      </div>

      <div className="flex flex-wrap gap-2">
        <FilterPill active={fieldFilter === "all"} onClick={() => setFieldFilter("all")}>
          Todos
        </FilterPill>
        {activeFields.map((f) => (
          <FilterPill
            key={f.id}
            active={fieldFilter === f.id}
            onClick={() => setFieldFilter(f.id)}
          >
            {f.name}
          </FilterPill>
        ))}
      </div>

      <div className="space-y-4">
        {visibleFields.map((field) => {
          const fieldBookings = confirmed
            .filter((b) => b.fieldId === field.id)
            .sort((a, b) => a.startMinute - b.startMinute);
          const gaps = computeFreeGaps(openM, closeM, fieldBookings);

          return (
            <section
              key={field.id}
              className="overflow-hidden rounded-2xl border border-line bg-white/60"
            >
              <header className="flex items-center gap-2 border-b border-line bg-white/80 px-4 py-3">
                <span className="h-2.5 w-2.5 rounded-full bg-lime" aria-hidden />
                <h3 className="font-display text-base font-bold text-ink">{field.name}</h3>
              </header>

              <div className="space-y-2 p-3">
                {fieldBookings.length === 0 && gaps.length === 1 ? (
                  <button
                    type="button"
                    onClick={() =>
                      openMarcar({
                        fieldId: field.id,
                        startMinute: gaps[0].startMinute,
                        endMinute: Math.min(gaps[0].startMinute + 60, gaps[0].endMinute),
                      })
                    }
                    className="w-full rounded-xl border border-dashed border-turf/30 bg-lime-soft/30 px-3 py-4 text-left text-sm text-muted hover:bg-lime-soft/60"
                  >
                    Livre · {minuteToTime(openM)}–{minuteToTime(closeM)} — tocar para marcar
                  </button>
                ) : (
                  <Timeline
                    bookings={fieldBookings}
                    gaps={gaps}
                    onBookingClick={setSelected}
                    onGapClick={(g) =>
                      openMarcar({
                        fieldId: field.id,
                        startMinute: g.startMinute,
                        endMinute: Math.min(g.startMinute + 60, g.endMinute),
                      })
                    }
                  />
                )}
              </div>
            </section>
          );
        })}
      </div>

      {showForm && (
        <BookingFormSheet
          slug={slug}
          date={date}
          fields={activeFields}
          venue={venue}
          defaultFieldId={prefill.fieldId || activeFields[0]?.id}
          defaultStart={prefill.startMinute}
          defaultEnd={prefill.endMinute}
          onClose={() => setShowForm(false)}
        />
      )}

      {selected && (
        <BookingDetailSheet
          booking={selected}
          slug={slug}
          onClose={() => setSelected(null)}
        />
      )}
    </div>
  );
}

function FilterPill({
  active,
  onClick,
  children,
}: {
  active: boolean;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`rounded-full px-3.5 py-1.5 text-sm font-semibold transition ${
        active
          ? "bg-turf text-on-turf"
          : "border border-line bg-white text-muted hover:bg-lime-soft/50"
      }`}
    >
      {children}
    </button>
  );
}

function Timeline({
  bookings,
  gaps,
  onBookingClick,
  onGapClick,
}: {
  bookings: BookingDTO[];
  gaps: { startMinute: number; endMinute: number }[];
  onBookingClick: (b: BookingDTO) => void;
  onGapClick: (g: { startMinute: number; endMinute: number }) => void;
}) {
  type Item =
    | { kind: "booking"; start: number; booking: BookingDTO }
    | { kind: "gap"; start: number; gap: { startMinute: number; endMinute: number } };

  const items: Item[] = [
    ...bookings.map((b) => ({ kind: "booking" as const, start: b.startMinute, booking: b })),
    ...gaps
      .filter((g) => g.endMinute - g.startMinute >= 15)
      .map((g) => ({ kind: "gap" as const, start: g.startMinute, gap: g })),
  ].sort((a, b) => a.start - b.start);

  return (
    <ul className="space-y-2">
      {items.map((item) => {
        if (item.kind === "gap") {
          return (
            <li key={`g-${item.gap.startMinute}`}>
              <button
                type="button"
                onClick={() => onGapClick(item.gap)}
                className="w-full rounded-xl border border-dashed border-line bg-sand/80 px-3 py-2.5 text-left text-xs text-muted hover:border-turf/40 hover:bg-lime-soft/40"
              >
                Livre ·{" "}
                <span className="tabular-nums font-medium">
                  {minuteToTime(item.gap.startMinute)}–{minuteToTime(item.gap.endMinute)}
                </span>
              </button>
            </li>
          );
        }
        const b = item.booking;
        return (
          <li key={b.id}>
            <button
              type="button"
              onClick={() => onBookingClick(b)}
              className="flex w-full items-start gap-3 rounded-xl border border-turf/15 bg-white px-3 py-3 text-left shadow-sm transition hover:border-turf/40"
            >
              <span className="w-[5.5rem] shrink-0 font-sans text-sm font-bold tabular-nums text-turf">
                {minuteToTime(b.startMinute)}
                <span className="block text-xs font-medium text-muted">
                  {minuteToTime(b.endMinute)}
                </span>
              </span>
              <span className="min-w-0 flex-1">
                <span className="flex flex-wrap items-center gap-2">
                  <BookingTitle b={b} />
                  {b.recurrence === "weekly" && <MensalistaTag />}
                </span>
                <span className="mt-0.5 block text-xs text-muted">{b.customerPhone}</span>
                {b.notes && (
                  <span className="mt-1 block truncate text-xs text-muted/80">{b.notes}</span>
                )}
              </span>
            </button>
          </li>
        );
      })}
    </ul>
  );
}

/* ───────── Booking form sheet ───────── */

function BookingFormSheet({
  slug,
  date,
  fields,
  venue,
  defaultFieldId,
  defaultStart,
  defaultEnd,
  onClose,
}: {
  slug: string;
  date: string;
  fields: FieldDTO[];
  venue: VenueDTO;
  defaultFieldId?: string;
  defaultStart?: number;
  defaultEnd?: number;
  onClose: () => void;
}) {
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const times = useMemo(
    () => generateTimeOptions(venue.openHour, venue.closeHour, 15),
    [venue.openHour, venue.closeHour],
  );

  const defaultStartStr = minuteToTime(defaultStart ?? venue.openHour * 60);
  const defaultEndStr = minuteToTime(
    defaultEnd ?? Math.min((defaultStart ?? venue.openHour * 60) + 60, venue.closeHour * 60),
  );

  function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setError(null);
    const fd = new FormData(e.currentTarget);
    const start = fd.get("startTime") as string;
    const end = fd.get("endTime") as string;
    const [sh, sm] = start.split(":").map(Number);
    const [eh, em] = end.split(":").map(Number);
    fd.set("startMinute", String(sh * 60 + sm));
    fd.set("endMinute", String(eh * 60 + em));
    fd.set("date", date);

    startTransition(async () => {
      const result = await createBookingAction(slug, fd);
      if (!result.ok) {
        setError(result.error);
        return;
      }
      onClose();
    });
  }

  return (
    <Sheet onClose={onClose} title="Marcar horário">
      <form onSubmit={onSubmit} className="space-y-3">
        <Select label="Campo" name="fieldId" defaultValue={defaultFieldId} required>
          {fields.map((f) => (
            <option key={f.id} value={f.id}>
              {f.name}
            </option>
          ))}
        </Select>

        <div className="grid grid-cols-2 gap-3">
          <Select label="Início" name="startTime" defaultValue={defaultStartStr} required>
            {times.slice(0, -1).map((t) => (
              <option key={t} value={t}>
                {t}
              </option>
            ))}
          </Select>
          <Select label="Fim" name="endTime" defaultValue={defaultEndStr} required>
            {times.slice(1).map((t) => (
              <option key={t} value={t}>
                {t}
              </option>
            ))}
          </Select>
        </div>

        <Input
          label="Responsável"
          name="responsibleName"
          required
          placeholder="Nome de quem reservou"
        />
        <Input
          label="Telefone"
          name="customerPhone"
          required
          placeholder="(11) 99999-0000"
          inputMode="tel"
        />
        <Input
          label="Nome do time / evento (opcional)"
          name="customerName"
          hint="Só para confronto ou campeonato"
          placeholder="Ex: Vs. Unidos · Campeonato"
        />
        <Textarea label="Observações (opcional)" name="notes" placeholder="Detalhes extras" />

        <label className="flex items-start gap-3 rounded-xl border border-line bg-lime-soft/40 px-3 py-3">
          <input
            type="checkbox"
            name="mensalista"
            className="mt-1 h-4 w-4 rounded border-line accent-turf"
          />
          <span>
            <span className="block text-sm font-semibold text-ink">Mensalista</span>
            <span className="block text-xs text-muted">
              Repete toda semana neste horário, sem data fim
            </span>
          </span>
        </label>

        {error && (
          <p className="rounded-xl bg-danger/10 px-3 py-2 text-sm text-danger">{error}</p>
        )}

        <div className="flex gap-2 pt-1">
          <Button type="button" variant="secondary" className="flex-1" onClick={onClose}>
            Cancelar
          </Button>
          <Button type="submit" className="flex-1" disabled={pending}>
            {pending ? "Salvando…" : "Confirmar"}
          </Button>
        </div>
      </form>
    </Sheet>
  );
}

/* ───────── Booking detail sheet ───────── */

function BookingDetailSheet({
  booking,
  slug,
  onClose,
}: {
  booking: BookingDTO;
  slug: string;
  onClose: () => void;
}) {
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const isWeekly = booking.recurrence === "weekly" && !!booking.seriesId;

  function cancel(mode: "this" | "future") {
    startTransition(async () => {
      const result = await cancelBookingAction(slug, booking.id, mode);
      if (!result.ok) {
        setError(result.error);
        return;
      }
      onClose();
    });
  }

  return (
    <Sheet onClose={onClose} title="Detalhe da marcação">
      <div className="space-y-4">
        <div className="rounded-xl border border-line bg-sand/80 p-4">
          <div className="flex flex-wrap items-center gap-2">
            <p className="font-display text-lg font-bold text-ink">
              <BookingTitle b={booking} />
            </p>
            {isWeekly && <MensalistaTag />}
          </div>
          <p className="mt-2 font-sans text-base font-semibold tabular-nums text-turf">
            {minuteToTime(booking.startMinute)} – {minuteToTime(booking.endMinute)}
          </p>
          <dl className="mt-3 space-y-1.5 text-sm">
            <div className="flex justify-between gap-4">
              <dt className="text-muted">Responsável</dt>
              <dd className="font-medium text-ink">{booking.responsibleName}</dd>
            </div>
            <div className="flex justify-between gap-4">
              <dt className="text-muted">Telefone</dt>
              <dd className="font-medium text-ink">{booking.customerPhone}</dd>
            </div>
            {booking.notes && (
              <div className="pt-1">
                <dt className="text-muted">Observações</dt>
                <dd className="mt-0.5 text-ink">{booking.notes}</dd>
              </div>
            )}
          </dl>
        </div>

        {error && (
          <p className="rounded-xl bg-danger/10 px-3 py-2 text-sm text-danger">{error}</p>
        )}

        <Button
          type="button"
          variant="danger"
          className="w-full"
          disabled={pending}
          onClick={() => cancel("this")}
        >
          {isWeekly ? "Cancelar só esta semana" : "Cancelar marcação"}
        </Button>

        {isWeekly && (
          <button
            type="button"
            disabled={pending}
            onClick={() => cancel("future")}
            className="w-full text-center text-xs font-medium text-muted underline-offset-2 hover:text-danger hover:underline disabled:opacity-50"
          >
            Cancelar este e as próximas
          </button>
        )}
      </div>
    </Sheet>
  );
}

function Sheet({
  title,
  onClose,
  children,
}: {
  title: string;
  onClose: () => void;
  children: React.ReactNode;
}) {
  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center sm:items-center">
      <button
        type="button"
        className="absolute inset-0 bg-ink/40 animate-fade-in"
        aria-label="Fechar"
        onClick={onClose}
      />
      <div className="relative z-10 max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-t-3xl border border-line bg-sand p-5 shadow-xl animate-sheet-up sm:rounded-3xl">
        <div className="mb-4 flex items-center justify-between gap-3">
          <h3 className="font-display text-lg font-bold text-ink">{title}</h3>
          <button
            type="button"
            onClick={onClose}
            className="rounded-full px-3 py-1 text-sm font-semibold text-muted hover:bg-white"
          >
            Fechar
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}

/* ───────── Fields + Settings ───────── */

export function AdminFields({
  fields,
  slug,
}: {
  fields: FieldDTO[];
  slug: string;
}) {
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const sorted = [...fields].sort((a, b) => a.sortOrder - b.sortOrder);

  function addField(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setError(null);
    const fd = new FormData(e.currentTarget);
    startTransition(async () => {
      const result = await addFieldAction(slug, fd);
      if (!result.ok) setError(result.error);
      else (e.target as HTMLFormElement).reset();
    });
  }

  function toggle(fieldId: string, active: boolean) {
    setError(null);
    startTransition(async () => {
      const result = await toggleFieldActiveAction(slug, fieldId, active);
      if (!result.ok) setError(result.error);
    });
  }

  function rename(fieldId: string, formData: FormData) {
    setError(null);
    startTransition(async () => {
      const result = await renameFieldAction(slug, fieldId, formData);
      if (!result.ok) setError(result.error);
    });
  }

  function remove(fieldId: string, name: string) {
    if (!confirm(`Excluir permanentemente o campo "${name}"? Esta ação não pode ser desfeita.`)) {
      return;
    }
    setError(null);
    startTransition(async () => {
      const result = await deleteFieldAction(slug, fieldId);
      if (!result.ok) setError(result.error);
    });
  }

  return (
    <div className="space-y-4">
      <div>
        <h2 className="font-display text-xl font-bold text-ink">Campos</h2>
        <p className="text-sm text-muted">Gerencie os gramados da arena</p>
      </div>

      {error && (
        <p className="rounded-xl bg-danger/10 px-3 py-2 text-sm text-danger">{error}</p>
      )}

      <ul className="space-y-3">
        {sorted.map((f) => (
          <li
            key={f.id}
            className="rounded-2xl border border-line bg-white/70 p-4"
          >
            <form
              className="flex flex-wrap items-end gap-3"
              action={(fd) => rename(f.id, fd)}
            >
              <Input
                label="Nome"
                name="name"
                defaultValue={f.name}
                className="min-w-[12rem] flex-1"
              />
              <Button type="submit" variant="secondary" disabled={pending}>
                Renomear
              </Button>
            </form>
            <div className="mt-3 flex flex-wrap gap-2">
              <Button
                type="button"
                variant="ghost"
                disabled={pending}
                onClick={() => toggle(f.id, !f.active)}
              >
                {f.active ? "Desativar" : "Reativar"}
              </Button>
              {!f.active && (
                <Button
                  type="button"
                  variant="danger"
                  disabled={pending || sorted.length <= 1}
                  onClick={() => remove(f.id, f.name)}
                >
                  Excluir
                </Button>
              )}
              <span className="ml-auto self-center">
                <Badge tone={f.active ? "lime" : "muted"}>
                  {f.active ? "Ativo" : "Inativo"}
                </Badge>
              </span>
            </div>
          </li>
        ))}
      </ul>

      <form onSubmit={addField} className="flex flex-wrap items-end gap-3 rounded-2xl border border-dashed border-line bg-white/40 p-4">
        <Input label="Novo campo" name="name" placeholder="Ex: Campo 4" className="min-w-[12rem] flex-1" required />
        <Button type="submit" disabled={pending}>
          Adicionar
        </Button>
      </form>
    </div>
  );
}

export function AdminSettings({
  venue,
  slug,
}: {
  venue: VenueDTO;
  slug: string;
}) {
  const [error, setError] = useState<string | null>(null);
  const [ok, setOk] = useState(false);
  const [pending, startTransition] = useTransition();

  function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setError(null);
    setOk(false);
    const fd = new FormData(e.currentTarget);
    startTransition(async () => {
      const result = await updateVenueSettingsAction(slug, fd);
      if (!result.ok) setError(result.error);
      else setOk(true);
    });
  }

  return (
    <div className="space-y-4">
      <div>
        <h2 className="font-display text-xl font-bold text-ink">Configurações</h2>
        <p className="text-sm text-muted">Horários e dados da arena</p>
      </div>

      <form onSubmit={onSubmit} className="space-y-3 rounded-2xl border border-line bg-white/70 p-4">
        <Input label="Nome" name="name" defaultValue={venue.name} required />
        <Input label="Telefone" name="phone" defaultValue={venue.phone || ""} />
        <Input label="Endereço" name="address" defaultValue={venue.address || ""} />
        <div className="grid grid-cols-3 gap-3">
          <Select label="Abre" name="openHour" defaultValue={String(venue.openHour)}>
            {Array.from({ length: 24 }, (_, h) => (
              <option key={h} value={h}>
                {String(h).padStart(2, "0")}:00
              </option>
            ))}
          </Select>
          <Select label="Fecha" name="closeHour" defaultValue={String(venue.closeHour)}>
            {Array.from({ length: 24 }, (_, h) => (
              <option key={h + 1} value={h + 1}>
                {String(h + 1).padStart(2, "0")}:00
              </option>
            ))}
          </Select>
          <Select label="Slot" name="slotMinutes" defaultValue={String(venue.slotMinutes)}>
            {[30, 45, 60, 90, 120].map((m) => (
              <option key={m} value={m}>
                {m} min
              </option>
            ))}
          </Select>
        </div>

        {error && (
          <p className="rounded-xl bg-danger/10 px-3 py-2 text-sm text-danger">{error}</p>
        )}
        {ok && (
          <p className="rounded-xl bg-lime-soft px-3 py-2 text-sm text-turf">Salvo.</p>
        )}

        <Button type="submit" disabled={pending}>
          {pending ? "Salvando…" : "Salvar"}
        </Button>
      </form>
    </div>
  );
}

export function AdminConfigPanel({
  fields,
  venue,
  slug,
}: {
  fields: FieldDTO[];
  venue: VenueDTO;
  slug: string;
}) {
  return (
    <div className="space-y-10 animate-fade-up" style={{ animationDelay: "60ms" }}>
      <AdminFields fields={fields} slug={slug} />
      <AdminSettings venue={venue} slug={slug} />
    </div>
  );
}
