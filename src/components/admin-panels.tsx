"use client";

import { useEffect, useMemo, useRef, useState, useTransition, type FormEvent } from "react";
import { createPortal } from "react-dom";
import { Badge, Button, Input, Select, Textarea } from "./ui";
import { PhoneInput } from "./phone-input";
import { WhatsAppIcon } from "./whatsapp-icon";
import {
  minuteToTime,
  timeToMinute,
  generateTimeOptions,
  computeFreeGaps,
  formatCompactDateLabel,
  hasEnded,
  weekdayName,
} from "@/lib/time";
import {
  addFieldAction,
  cancelBookingAction,
  confirmPublicBookingAction,
  createBookingAction,
  createWeeklySeriesAction,
  deleteFieldAction,
  endWeeklySeriesAction,
  removeFieldPhotoAction,
  removeVenueLogoAction,
  setBookingNotRealizedAction,
  suggestBrandColorAction,
  toggleFieldActiveAction,
  updateBookingAction,
  updateBrandColorAction,
  updateFieldAction,
  updateVenueInfoAction,
  updateVenuePublicBookingAction,
  updateWeeklySeriesAction,
  uploadFieldPhotoAction,
  uploadVenueLogoAction,
} from "@/lib/actions";
import { LOGO_MAX_UPLOAD_BYTES } from "@/lib/venue-logo";
import { brandTheme, DEFAULT_BRAND_COLOR, DEFAULT_THEME } from "@/lib/brand-color";
import { FIELD_DESCRIPTION_MAX, FIELD_PHOTO_MAX_UPLOAD_BYTES } from "@/lib/field-photo";
import { PAYMENT_METHODS, paymentMethodLabel } from "@/lib/payment";
import { centsToInput, formatBRL, priceForDuration } from "@/lib/money";
import {
  PIX_CITY_MAX,
  PIX_KEY_TYPES,
  PIX_RECEIVER_NAME_MAX,
  formatPixKey,
  isPixKeyType,
  type PixKeyType,
} from "@/lib/pix";
import { whatsappHref } from "@/lib/whatsapp";
import type { BlockedMensalista } from "@/lib/weekly";

export type FieldDTO = {
  id: string;
  name: string;
  sortOrder: number;
  active: boolean;
  hourlyPriceCents: number | null;
  description: string | null;
  photoUrl: string | null;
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
  paymentMethod: string;
  status: string;
  recurrence: string;
  seriesId: string | null;
  source: string;
  priceCents: number | null;
  awaitingConfirmation: boolean;
  notRealized: boolean;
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
  publicMinNoticeMinutes: number;
  publicBookingEnabled: boolean;
  publicBookingAvailable: boolean;
  logoUrl: string | null;
  brandColor: string | null;
  pix: {
    keyType: string | null;
    key: string | null;
    receiverName: string | null;
    city: string | null;
  } | null;
};

export type PendingPublicDTO = {
  id: string;
  date: string;
  startMinute: number;
  endMinute: number;
  fieldName: string;
  responsibleName: string;
  paymentMethod: string;
  priceCents: number | null;
};

/** Reservas pelo link de qualquer dia que o dono ainda não confirmou. */
export function PendingPublicBookings({
  items,
  slug,
  currentDate,
  canConfirm,
  onOpenDay,
}: {
  items: PendingPublicDTO[];
  slug: string;
  currentDate: string;
  canConfirm: boolean;
  onOpenDay: (date: string) => void;
}) {
  const [open, setOpen] = useState(false);

  if (items.length === 0) return null;

  if (items.length === 1) {
    return (
      <section className="space-y-2.5 rounded-2xl border border-amber-200 bg-amber-50 p-3 sm:p-4 animate-fade-up">
        <h2 className="font-display text-base font-bold text-amber-950">1 reserva pelo link para confirmar</h2>
        <PendingPublicList
          items={items}
          slug={slug}
          currentDate={currentDate}
          canConfirm={canConfirm}
          onOpenDay={onOpenDay}
        />
      </section>
    );
  }

  const next = items[0];

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="flex w-full items-center gap-3 rounded-2xl border border-amber-200 bg-amber-50 p-3 text-left transition hover:bg-amber-100/70 sm:p-4 animate-fade-up"
      >
        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-amber-400 font-display text-lg font-bold text-amber-950">
          {items.length}
        </span>
        <span className="min-w-0 flex-1">
          <span className="block font-display text-base font-bold text-amber-950">
            Reservas pelo link para confirmar
          </span>
          <span className="block truncate text-xs text-amber-900">
            Próxima: {formatCompactDateLabel(next.date)} · {minuteToTime(next.startMinute)} · {next.fieldName}
          </span>
        </span>
        <span className="shrink-0 rounded-lg bg-white px-3 py-1.5 text-xs font-bold text-ink shadow-sm">
          Avaliar
        </span>
      </button>

      {open && (
        <Sheet title={`${items.length} reservas para confirmar`} onClose={() => setOpen(false)}>
          <PendingPublicList
            items={items}
            slug={slug}
            currentDate={currentDate}
            canConfirm={canConfirm}
            onOpenDay={(d) => {
              setOpen(false);
              onOpenDay(d);
            }}
          />
        </Sheet>
      )}
    </>
  );
}

function PendingPublicList({
  items,
  slug,
  currentDate,
  canConfirm,
  onOpenDay,
}: {
  items: PendingPublicDTO[];
  slug: string;
  currentDate: string;
  canConfirm: boolean;
  onOpenDay: (date: string) => void;
}) {
  const [confirmingId, setConfirmingId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  function confirm(id: string) {
    setError(null);
    setConfirmingId(id);
    startTransition(async () => {
      const result = await confirmPublicBookingAction(slug, id);
      if (!result.ok) setError(result.error);
      setConfirmingId(null);
    });
  }

  return (
    <div className="space-y-2">
      <ul className="space-y-2">
        {items.map((b) => (
          <li key={b.id} className="rounded-xl border border-amber-200/80 bg-white/90 p-2.5">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div className="min-w-0">
                <p className="text-sm font-bold text-ink">
                  {formatCompactDateLabel(b.date)} · {minuteToTime(b.startMinute)} – {minuteToTime(b.endMinute)}
                </p>
                <p className="mt-0.5 truncate text-xs text-muted">
                  {b.fieldName} · {b.responsibleName}
                  {b.priceCents !== null ? ` · ${formatBRL(b.priceCents)}` : ""}
                </p>
              </div>
              <PaymentTag method={b.paymentMethod} />
            </div>
            {canConfirm && b.paymentMethod === "pix" && (
              <p className="mt-1.5 text-xs text-amber-900">Confira o Pix no app do banco antes de confirmar.</p>
            )}
            <div className="mt-2 flex gap-2">
              {b.date !== currentDate && (
                <button
                  type="button"
                  onClick={() => onOpenDay(b.date)}
                  className="flex-1 rounded-lg border border-line bg-white px-3 py-1.5 text-xs font-semibold text-ink transition hover:bg-sand"
                >
                  Ver no dia
                </button>
              )}
              {canConfirm && (
                <button
                  type="button"
                  onClick={() => confirm(b.id)}
                  disabled={pending}
                  className="flex-1 rounded-lg bg-turf px-3 py-1.5 text-xs font-bold text-on-turf transition hover:brightness-110 disabled:opacity-60"
                >
                  {confirmingId === b.id ? "Confirmando…" : "Confirmar"}
                </button>
              )}
            </div>
          </li>
        ))}
      </ul>
      {error && <p className="rounded-xl bg-danger/10 px-3 py-2 text-sm text-danger">{error}</p>}
    </div>
  );
}

function MensalistaTag() {
  return <Badge tone="lime">Mensalista</Badge>;
}

function PublicLinkTag() {
  return <Badge tone="default">Link</Badge>;
}

function AwaitingConfirmationTag() {
  return <Badge tone="warning">A confirmar</Badge>;
}

function NotRealizedTag() {
  return <Badge tone="danger">Não pagou / não veio</Badge>;
}

function PaymentTag({ method }: { method: string }) {
  if (!method || method === "unpaid") {
    return <Badge tone="muted">A combinar</Badge>;
  }
  return <Badge tone="default">{paymentMethodLabel(method)}</Badge>;
}

function BookingTitle({ b }: { b: BookingDTO }) {
  return <span className="font-medium text-ink">{b.responsibleName}</span>;
}

function WhatsAppLink({
  phone,
  label = "WhatsApp",
  message,
  className,
  compact = false,
}: {
  phone: string;
  label?: string;
  message?: string;
  className?: string;
  compact?: boolean;
}) {
  const href = whatsappHref(phone, message);
  if (!href) return null;

  return (
    <a
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      aria-label={`WhatsApp ${label}`}
      title="Abrir WhatsApp"
      className={className}
      onClick={(e) => e.stopPropagation()}
    >
      <WhatsAppIcon className={compact ? "h-5 w-5" : "h-4 w-4"} />
      {!compact && <span>WhatsApp</span>}
    </a>
  );
}

export type WeeklySeriesDTO = {
  id: string;
  fieldId: string;
  fieldName: string;
  weekday: number;
  startMinute: number;
  endMinute: number;
  responsibleName: string;
  customerPhone: string;
  notes: string | null;
  paymentMethod: string;
  priceCents: number | null;
  startDate: string;
  endDate: string | null;
};

/* ───────── Agenda (única vista operacional) ───────── */

export function AdminSchedule({
  fields,
  bookings,
  venue,
  slug,
  date,
  blockedMensalistas = [],
  canManageBookings = false,
  canEditMensalistas = false,
}: {
  fields: FieldDTO[];
  bookings: BookingDTO[];
  venue: VenueDTO;
  slug: string;
  date: string;
  blockedMensalistas?: BlockedMensalista[];
  canManageBookings?: boolean;
  canEditMensalistas?: boolean;
}) {
  const [fieldFilter, setFieldFilter] = useState<string>("all");
  const [bookedOnly, setBookedOnly] = useState(true);
  const [showForm, setShowForm] = useState(false);
  const [prefill, setPrefill] = useState<{
    fieldId?: string;
    startMinute?: number;
    endMinute?: number;
  }>({});
  const [selected, setSelected] = useState<BookingDTO | null>(null);
  const [blockedOpen, setBlockedOpen] = useState(false);

  const activeFields = fields.filter((f) => f.active).sort((a, b) => a.sortOrder - b.sortOrder);
  const confirmed = bookings.filter((b) => b.status === "confirmed");
  const openM = venue.openHour * 60;
  const closeM = venue.closeHour * 60;
  const visibleFields =
    fieldFilter === "all" ? activeFields : activeFields.filter((f) => f.id === fieldFilter);

  function openMarcar(opts?: { fieldId?: string; startMinute?: number; endMinute?: number }) {
    if (!canManageBookings) return;
    setPrefill(opts || {});
    setShowForm(true);
  }

  return (
    <div className="space-y-3 animate-fade-up sm:space-y-4" style={{ animationDelay: "60ms" }}>
      <div className="flex items-center justify-between gap-2">
        <h2 className="hidden font-display text-xl font-bold text-ink sm:block">Agenda</h2>
        <div className="flex w-full shrink-0 items-center gap-2 sm:ml-auto sm:w-auto">
          <Button
            type="button"
            variant="secondary"
            onClick={() => setBookedOnly((v) => !v)}
            aria-pressed={bookedOnly}
            className="flex-1 sm:flex-none"
          >
            {bookedOnly ? "Ver livres" : "Só marcados"}
          </Button>
          {canManageBookings ? (
            <Button type="button" onClick={() => openMarcar()} variant="lime" className="flex-1 sm:flex-none">
              + Marcar
            </Button>
          ) : null}
        </div>
      </div>

      {blockedMensalistas.length > 0 && (
        <div className="rounded-2xl border border-danger/25 bg-danger/5 px-3 py-2.5 sm:px-4 sm:py-3" role="status">
          <button
            type="button"
            onClick={() => setBlockedOpen((v) => !v)}
            className="flex w-full items-center justify-between gap-2 text-left sm:pointer-events-none"
            aria-expanded={blockedOpen}
          >
            <p className="text-sm font-semibold text-danger">
              {blockedMensalistas.length === 1
                ? "1 mensalista não entrou hoje"
                : `${blockedMensalistas.length} mensalistas não entraram hoje`}
            </p>
            <span className="text-xs font-semibold text-danger sm:hidden" aria-hidden>
              {blockedOpen ? "−" : "+"}
            </span>
          </button>
          <ul className={`mt-2 space-y-1.5 ${blockedOpen ? "block" : "hidden sm:block"}`}>
            {blockedMensalistas.map((b) => (
              <li key={b.seriesId} className="text-sm text-ink">
                <span className="font-medium">{b.responsibleName}</span>
                <span className="text-muted">
                  {" "}
                  · {b.fieldName} · {minuteToTime(b.startMinute)}–
                  {minuteToTime(b.endMinute)} — horário com{" "}
                </span>
                <span className="font-medium">{b.blockedByName}</span>
              </li>
            ))}
          </ul>
        </div>
      )}

      {activeFields.length === 0 && (
        <p className="rounded-2xl border border-dashed border-line bg-white/50 p-6 text-center text-muted">
          Nenhum campo ativo.
        </p>
      )}

      {activeFields.length > 1 && (
        <div className="-mx-4 flex gap-2 overflow-x-auto px-4 pb-0.5 sm:mx-0 sm:flex-wrap sm:overflow-visible sm:px-0">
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
      )}

      <div className="space-y-3 sm:space-y-4">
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
              <header className="flex items-center gap-2 border-b border-line bg-white/80 px-3 py-2.5 sm:px-4 sm:py-3">
                <span className="h-2 w-2 rounded-full bg-lime sm:h-2.5 sm:w-2.5" aria-hidden />
                <h3 className="font-display text-sm font-bold text-ink sm:text-base">{field.name}</h3>
                <span className="ml-auto text-xs font-medium text-muted">
                  {fieldBookings.length}
                  <span className="hidden sm:inline">
                    {" "}
                    {fieldBookings.length === 1 ? "marcação" : "marcações"}
                  </span>
                </span>
              </header>

              <div className="space-y-1.5 p-2 sm:space-y-2 sm:p-3">
                {fieldBookings.length === 0 ? (
                  bookedOnly ? (
                    <p className="px-1 py-2 text-sm text-muted sm:py-3">Livre o dia todo.</p>
                  ) : canManageBookings ? (
                    <button
                      type="button"
                      onClick={() =>
                        openMarcar({
                          fieldId: field.id,
                          startMinute: gaps[0]?.startMinute ?? openM,
                          endMinute: Math.min(
                            (gaps[0]?.startMinute ?? openM) + 60,
                            gaps[0]?.endMinute ?? closeM,
                          ),
                        })
                      }
                      className="w-full rounded-xl border border-dashed border-turf/30 bg-lime-soft/30 px-3 py-3 text-left text-sm text-muted hover:bg-lime-soft/60 sm:py-4"
                    >
                      Livre · {minuteToTime(openM)}–{minuteToTime(closeM)} — tocar para marcar
                    </button>
                  ) : (
                    <p className="rounded-xl border border-dashed border-line bg-sand/80 px-3 py-3 text-sm text-muted sm:py-4">
                      Livre · {minuteToTime(openM)}–{minuteToTime(closeM)}
                    </p>
                  )
                ) : (
                  <Timeline
                    bookings={fieldBookings}
                    gaps={bookedOnly ? [] : gaps}
                    venueName={venue.name}
                    canManageBookings={canManageBookings}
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

      {showForm && canManageBookings && (
        <BookingFormSheet
          slug={slug}
          date={date}
          fields={activeFields}
          venue={venue}
          defaultFieldId={prefill.fieldId || activeFields[0]?.id}
          defaultStart={prefill.startMinute}
          defaultEnd={prefill.endMinute}
          canEditMensalistas={canEditMensalistas}
          onClose={() => setShowForm(false)}
        />
      )}

      {selected && (
        <BookingDetailSheet
          booking={selected}
          slug={slug}
          fields={activeFields}
          venue={venue}
          canManageBookings={canManageBookings}
          canEditMensalistas={canEditMensalistas}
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
      className={`shrink-0 rounded-full border px-3.5 py-1.5 text-sm font-semibold transition ${
        active
          ? "border-turf bg-turf text-on-turf"
          : "border-line bg-white text-muted hover:bg-lime-soft/50"
      }`}
    >
      {children}
    </button>
  );
}

function Timeline({
  bookings,
  gaps,
  venueName,
  canManageBookings = false,
  onBookingClick,
  onGapClick,
}: {
  bookings: BookingDTO[];
  gaps: { startMinute: number; endMinute: number }[];
  venueName: string;
  canManageBookings?: boolean;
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
    <ul className="space-y-1.5 sm:space-y-2">
      {items.map((item) => {
        if (item.kind === "gap") {
          const label = (
            <>
              Livre ·{" "}
              <span className="tabular-nums font-medium">
                {minuteToTime(item.gap.startMinute)}–{minuteToTime(item.gap.endMinute)}
              </span>
            </>
          );
          return (
            <li key={`g-${item.gap.startMinute}`}>
              {canManageBookings ? (
                <button
                  type="button"
                  onClick={() => onGapClick(item.gap)}
                  className="w-full rounded-xl border border-dashed border-line bg-sand/80 px-3 py-2 text-left text-xs text-muted hover:border-turf/40 hover:bg-lime-soft/40"
                >
                  {label}
                </button>
              ) : (
                <div className="w-full rounded-xl border border-dashed border-line bg-sand/80 px-3 py-2 text-left text-xs text-muted">
                  {label}
                </div>
              )}
            </li>
          );
        }
        const b = item.booking;
        const waMessage = `Olá ${b.responsibleName}! Aqui é da Arena ${venueName} — sobre seu horário ${minuteToTime(b.startMinute)}–${minuteToTime(b.endMinute)}.`;
        return (
          <li key={b.id} className="flex gap-1.5">
            <button
              type="button"
              onClick={() => onBookingClick(b)}
              className="flex min-w-0 flex-1 items-center gap-3 rounded-xl border border-turf/15 bg-white px-3 py-2.5 text-left transition hover:border-turf/40 sm:items-start sm:py-3 sm:shadow-sm"
            >
              <span className="shrink-0 font-sans text-sm font-bold tabular-nums text-turf">
                <span className="sm:hidden">
                  {minuteToTime(b.startMinute)}–{minuteToTime(b.endMinute)}
                </span>
                <span className="hidden w-[5.5rem] sm:block">
                  {minuteToTime(b.startMinute)}
                  <span className="block text-xs font-medium text-muted">
                    {minuteToTime(b.endMinute)}
                  </span>
                </span>
              </span>
              <span className="min-w-0 flex-1">
                <span className="flex flex-wrap items-center gap-1.5">
                  <BookingTitle b={b} />
                  {b.recurrence === "weekly" && <MensalistaTag />}
                  {b.source === "public" && <PublicLinkTag />}
                  {b.awaitingConfirmation && <AwaitingConfirmationTag />}
                  {b.notRealized && <NotRealizedTag />}
                </span>
                {(b.customerPhone || b.notes?.trim()) && (
                  <span className="mt-0.5 hidden text-xs text-muted sm:block">
                    {b.customerPhone}
                    {b.notes?.trim() ? ` · ${b.notes}` : ""}
                  </span>
                )}
              </span>
            </button>
            <WhatsAppLink
              phone={b.customerPhone}
              label={b.responsibleName}
              message={waMessage}
              compact
              className="flex shrink-0 items-center justify-center rounded-xl border border-turf/20 bg-lime-soft/50 px-3 text-turf transition hover:border-turf/40 hover:bg-lime-soft"
            />
          </li>
        );
      })}
    </ul>
  );
}

/* ───────── Booking form sheet ───────── */

function timeStrToMinute(value: string): number {
  const [h, m] = value.split(":").map(Number);
  return h * 60 + m;
}

/** Sugere o valor pelo preço/hora do campo até o dono digitar outro. */
function PriceInput({
  suggestedCents,
  initialCents,
  label = "Valor (R$)",
}: {
  suggestedCents: number | null;
  initialCents?: number | null;
  label?: string;
}) {
  const [typed, setTyped] = useState<string | null>(
    initialCents != null ? centsToInput(initialCents) : null,
  );
  return (
    <Input
      label={label}
      name="price"
      inputMode="decimal"
      placeholder="A combinar"
      value={typed ?? centsToInput(suggestedCents)}
      onChange={(e) => setTyped(e.target.value)}
    />
  );
}

function BookingFormSheet({
  slug,
  date,
  fields,
  venue,
  defaultFieldId,
  defaultStart,
  defaultEnd,
  booking,
  canEditMensalistas = false,
  onClose,
}: {
  slug: string;
  date: string;
  fields: FieldDTO[];
  venue: VenueDTO;
  defaultFieldId?: string;
  defaultStart?: number;
  defaultEnd?: number;
  booking?: BookingDTO;
  canEditMensalistas?: boolean;
  onClose: () => void;
}) {
  const editing = !!booking;
  const isWeekly = !!booking && booking.recurrence === "weekly" && !!booking.seriesId;
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const times = useMemo(
    () => generateTimeOptions(venue.openHour, venue.closeHour, 15),
    [venue.openHour, venue.closeHour],
  );

  const defaultStartStr = minuteToTime(
    booking?.startMinute ?? defaultStart ?? venue.openHour * 60,
  );
  const defaultEndStr = minuteToTime(
    booking?.endMinute ??
      defaultEnd ??
      Math.min((defaultStart ?? venue.openHour * 60) + 60, venue.closeHour * 60),
  );
  const [fieldId, setFieldId] = useState(booking?.fieldId ?? defaultFieldId ?? fields[0]?.id);
  const [startStr, setStartStr] = useState(defaultStartStr);
  const [endStr, setEndStr] = useState(defaultEndStr);
  const suggestedPrice = priceForDuration(
    fields.find((f) => f.id === fieldId)?.hourlyPriceCents ?? null,
    Math.max(0, timeStrToMinute(endStr) - timeStrToMinute(startStr)),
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
    if (booking) fd.set("bookingId", booking.id);

    startTransition(async () => {
      const result = editing
        ? await updateBookingAction(slug, fd)
        : await createBookingAction(slug, fd);
      if (!result.ok) {
        setError(result.error);
        return;
      }
      onClose();
    });
  }

  return (
    <Sheet onClose={onClose} title={editing ? "Editar marcação" : "Marcar horário"}>
      <form onSubmit={onSubmit} className="space-y-2.5">
        <Select
          label="Campo"
          name="fieldId"
          defaultValue={booking?.fieldId ?? defaultFieldId}
          onChange={(e) => setFieldId(e.target.value)}
          required
        >
          {fields.map((f) => (
            <option key={f.id} value={f.id}>
              {f.name}
            </option>
          ))}
        </Select>

        <div className="grid grid-cols-2 gap-2.5">
          <Select
            label="Início"
            name="startTime"
            defaultValue={defaultStartStr}
            onChange={(e) => setStartStr(e.target.value)}
            required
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
            defaultValue={defaultEndStr}
            onChange={(e) => setEndStr(e.target.value)}
            required
          >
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
          defaultValue={booking?.responsibleName}
          placeholder="Nome de quem reservou"
        />
        <PhoneInput
          label="Telefone"
          name="customerPhone"
          required
          defaultValue={booking?.customerPhone}
        />
        <div className="grid grid-cols-2 gap-2.5">
          <PriceInput suggestedCents={suggestedPrice} initialCents={booking?.priceCents} />
          <Select
            label="Pagamento"
            name="paymentMethod"
            defaultValue={booking?.paymentMethod ?? "unpaid"}
          >
            {PAYMENT_METHODS.map((m) => (
              <option key={m.value} value={m.value}>
                {m.label}
              </option>
            ))}
          </Select>
        </div>
        <Textarea
          label="Observações (opcional)"
          name="notes"
          defaultValue={booking?.notes ?? undefined}
          placeholder="Detalhes extras"
        />

        {!editing && canEditMensalistas && (
          <label className="flex items-start gap-2.5 rounded-xl border border-line bg-lime-soft/40 px-3 py-2.5">
            <input
              type="checkbox"
              name="mensalista"
              className="mt-0.5 h-4 w-4 rounded border-line accent-turf"
            />
            <span>
              <span className="block text-sm font-semibold text-ink">Mensalista</span>
              <span className="block text-xs text-muted">
                Repete toda semana neste horário
              </span>
            </span>
          </label>
        )}

        {editing && isWeekly && canEditMensalistas && (
          <fieldset className="space-y-1.5 rounded-xl border border-line bg-white/70 px-3 py-2.5">
            <legend className="px-1 text-sm font-semibold text-ink">Aplicar alteração</legend>
            <label className="flex items-center gap-2 text-sm text-ink">
              <input
                type="radio"
                name="scope"
                value="this"
                defaultChecked
                className="accent-turf"
              />
              Só esta marcação
            </label>
            <label className="flex items-center gap-2 text-sm text-ink">
              <input type="radio" name="scope" value="future" className="accent-turf" />
              Esta e as próximas
            </label>
          </fieldset>
        )}

        {error && (
          <p className="rounded-xl bg-danger/10 px-3 py-2 text-sm text-danger">{error}</p>
        )}

        <div className="flex gap-2 pt-0.5">
          <Button type="button" variant="secondary" className="flex-1" onClick={onClose}>
            Cancelar
          </Button>
          <Button type="submit" className="flex-1" disabled={pending}>
            {pending ? "Salvando…" : editing ? "Salvar" : "Confirmar"}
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
  fields,
  venue,
  canManageBookings = false,
  canEditMensalistas = false,
  onClose,
}: {
  booking: BookingDTO;
  slug: string;
  fields: FieldDTO[];
  venue: VenueDTO;
  canManageBookings?: boolean;
  canEditMensalistas?: boolean;
  onClose: () => void;
}) {
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const [editing, setEditing] = useState(false);
  const [confirmMode, setConfirmMode] = useState<"this" | "future" | null>(null);
  const isWeekly = booking.recurrence === "weekly" && !!booking.seriesId;
  const fieldName =
    booking.fieldName || fields.find((f) => f.id === booking.fieldId)?.name || "Campo";

  function runCancel(mode: "this" | "future") {
    setError(null);
    startTransition(async () => {
      const result = await cancelBookingAction(slug, booking.id, mode);
      if (!result.ok) {
        setError(result.error);
        setConfirmMode(null);
        return;
      }
      onClose();
    });
  }

  function runConfirm() {
    setError(null);
    startTransition(async () => {
      const result = await confirmPublicBookingAction(slug, booking.id);
      if (!result.ok) {
        setError(result.error);
        return;
      }
      onClose();
    });
  }

  const gameEnded = hasEnded(booking.date, booking.endMinute);

  function runNotRealized(value: boolean) {
    setError(null);
    startTransition(async () => {
      const result = await setBookingNotRealizedAction(slug, booking.id, value);
      if (!result.ok) {
        setError(result.error);
        return;
      }
      onClose();
    });
  }

  if (editing && canManageBookings) {
    return (
      <BookingFormSheet
        slug={slug}
        date={booking.date}
        fields={fields}
        venue={venue}
        booking={booking}
        canEditMensalistas={canEditMensalistas}
        onClose={() => {
          setEditing(false);
          onClose();
        }}
      />
    );
  }

  if (confirmMode && canManageBookings) {
    const endingSeries = confirmMode === "future";
    return (
      <Sheet
        onClose={() => !pending && setConfirmMode(null)}
        title={endingSeries ? "Encerrar mensalista?" : "Cancelar marcação?"}
      >
        <div className="space-y-3">
          <p className="text-sm leading-relaxed text-ink">
            {endingSeries ? (
              <>
                Vai cancelar <span className="font-semibold">{booking.responsibleName}</span> em{" "}
                <span className="font-semibold">{fieldName}</span> (
                {`${minuteToTime(booking.startMinute)}–${minuteToTime(booking.endMinute)}`}) nesta
                data e nas próximas. O mensalista deixa de repetir.
              </>
            ) : isWeekly ? (
              <>
                Cancela só esta semana de{" "}
                <span className="font-semibold">{booking.responsibleName}</span> em{" "}
                <span className="font-semibold">{fieldName}</span> (
                {`${minuteToTime(booking.startMinute)}–${minuteToTime(booking.endMinute)}`}). As
                semanas seguintes continuam.
              </>
            ) : (
              <>
                Remove a marcação de{" "}
                <span className="font-semibold">{booking.responsibleName}</span> em{" "}
                <span className="font-semibold">{fieldName}</span> (
                {`${minuteToTime(booking.startMinute)}–${minuteToTime(booking.endMinute)}`}).
              </>
            )}
          </p>

          {error && (
            <p className="rounded-xl bg-danger/10 px-3 py-2 text-sm text-danger">{error}</p>
          )}

          <div className="flex gap-2 pt-0.5">
            <Button
              type="button"
              variant="secondary"
              className="flex-1"
              disabled={pending}
              onClick={() => setConfirmMode(null)}
            >
              Voltar
            </Button>
            <Button
              type="button"
              variant="danger"
              className="flex-1"
              disabled={pending}
              onClick={() => runCancel(confirmMode)}
            >
              {pending ? "Cancelando…" : endingSeries ? "Encerrar" : "Confirmar cancelamento"}
            </Button>
          </div>
        </div>
      </Sheet>
    );
  }

  return (
    <Sheet onClose={onClose} title="Detalhe da marcação">
      <div className="space-y-3">
        <div className="rounded-xl border border-line bg-white/80 p-3">
          <div className="flex flex-wrap items-center gap-1.5">
            <p className="font-display text-base font-bold text-ink">
              <BookingTitle b={booking} />
            </p>
            {isWeekly && <MensalistaTag />}
            {booking.source === "public" && <PublicLinkTag />}
            {booking.awaitingConfirmation && <AwaitingConfirmationTag />}
            {booking.notRealized && <NotRealizedTag />}
            <PaymentTag method={booking.paymentMethod} />
          </div>
          <p className="mt-1.5 font-sans text-sm font-semibold tabular-nums text-turf">
            {minuteToTime(booking.startMinute)} – {minuteToTime(booking.endMinute)}
          </p>
          <dl className="mt-2.5 space-y-1 text-sm">
            <div className="flex justify-between gap-3">
              <dt className="text-muted">Campo</dt>
              <dd className="font-medium text-ink">{fieldName}</dd>
            </div>
            <div className="flex justify-between gap-3">
              <dt className="text-muted">Telefone</dt>
              <dd className="font-medium text-ink">{booking.customerPhone}</dd>
            </div>
            <div className="flex justify-between gap-3">
              <dt className="text-muted">Pagamento</dt>
              <dd className="font-medium text-ink">{paymentMethodLabel(booking.paymentMethod)}</dd>
            </div>
            {booking.priceCents !== null && (
              <div className="flex justify-between gap-3">
                <dt className="text-muted">Valor</dt>
                <dd className="font-medium tabular-nums text-ink">{formatBRL(booking.priceCents)}</dd>
              </div>
            )}
            <div className="pt-0.5">
              <dt className="text-muted">Observações</dt>
              <dd className="mt-0.5 text-ink">
                {booking.notes?.trim() ? booking.notes : "Sem observações"}
              </dd>
            </div>
          </dl>
        </div>

        {error && (
          <p className="rounded-xl bg-danger/10 px-3 py-2 text-sm text-danger">{error}</p>
        )}

        <WhatsAppLink
          phone={booking.customerPhone}
          label={booking.responsibleName}
          message={`Olá ${booking.responsibleName}! Aqui é da Arena ${venue.name} — sobre seu horário ${minuteToTime(booking.startMinute)}–${minuteToTime(booking.endMinute)}.`}
          className="flex w-full items-center justify-center gap-2 rounded-xl bg-lime px-4 py-2.5 text-sm font-bold text-turf-deep transition hover:brightness-95"
        />

        {canManageBookings ? (
          <>
            {booking.awaitingConfirmation && (
              <div className="space-y-2 rounded-xl border border-amber-200 bg-amber-50 p-3">
                {booking.paymentMethod === "pix" && (
                  <p className="text-sm text-amber-900">
                    Confira o Pix no app do banco antes de confirmar.
                  </p>
                )}
                <Button
                  type="button"
                  variant="primary"
                  className="w-full"
                  disabled={pending}
                  onClick={runConfirm}
                >
                  {pending ? "Confirmando…" : "Confirmar reserva"}
                </Button>
              </div>
            )}

            <Button
              type="button"
              variant={booking.awaitingConfirmation ? "secondary" : "primary"}
              className="w-full"
              disabled={pending}
              onClick={() => setEditing(true)}
            >
              Editar marcação
            </Button>

            {(booking.notRealized || gameEnded) && (
              <Button
                type="button"
                variant="secondary"
                className="w-full"
                disabled={pending}
                onClick={() => runNotRealized(!booking.notRealized)}
              >
                {booking.notRealized ? "Desfazer: não pagou / não veio" : "Não pagou / não veio"}
              </Button>
            )}

            <Button
              type="button"
              variant="secondary"
              className="w-full"
              disabled={pending}
              onClick={() => setConfirmMode("this")}
            >
              {isWeekly ? "Cancelar só esta semana…" : "Cancelar marcação…"}
            </Button>

            {isWeekly && canEditMensalistas && (
              <Button
                type="button"
                variant="ghost"
                className="w-full text-danger hover:bg-danger/10 hover:text-danger"
                disabled={pending}
                onClick={() => setConfirmMode("future")}
              >
                Encerrar mensalista…
              </Button>
            )}
          </>
        ) : null}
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
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);

  if (!mounted) return null;

  return createPortal(
    <div className="fixed inset-0 z-[100] flex items-center justify-center p-4">
      <button
        type="button"
        className="absolute inset-0 bg-ink/40 animate-fade-in"
        aria-label="Fechar"
        onClick={onClose}
      />
      <div className="relative z-10 max-h-[min(32rem,85dvh)] w-full max-w-sm overflow-y-auto rounded-2xl border border-line bg-sand p-4 shadow-xl animate-fade-up">
        <div className="mb-3 flex items-center justify-between gap-2">
          <h3 className="font-display text-base font-bold text-ink">{title}</h3>
          <button
            type="button"
            onClick={onClose}
            className="flex h-8 w-8 items-center justify-center rounded-lg text-muted transition hover:bg-white hover:text-ink"
            aria-label="Fechar"
          >
            <svg
              xmlns="http://www.w3.org/2000/svg"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              aria-hidden
              className="h-5 w-5"
            >
              <path d="M6 6l12 12M18 6L6 18" />
            </svg>
          </button>
        </div>
        {children}
      </div>
    </div>,
    document.body,
  );
}

/* ───────── Fields + Settings ───────── */

function SettingsSection({
  title,
  description,
  children,
}: {
  title: string;
  description?: string;
  children: React.ReactNode;
}) {
  return (
    <section className="space-y-4 rounded-2xl border border-line bg-white/70 p-4 sm:p-5">
      <div>
        <h2 className="font-display text-lg font-bold text-ink">{title}</h2>
        {description && <p className="mt-0.5 text-sm text-muted">{description}</p>}
      </div>
      {children}
    </section>
  );
}

export function AdminFields({ fields, slug }: { fields: FieldDTO[]; slug: string }) {
  const [error, setError] = useState<string | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const sorted = [...fields].sort((a, b) => a.sortOrder - b.sortOrder);
  const editing = editingId ? sorted.find((f) => f.id === editingId) ?? null : null;

  function addField(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setError(null);
    const form = e.currentTarget;
    const fd = new FormData(form);
    startTransition(async () => {
      const result = await addFieldAction(slug, fd);
      if (!result.ok) setError(result.error);
      else form.reset();
    });
  }

  return (
    <SettingsSection
      title="Campos"
      description="Toque em um campo para mudar nome, valor, foto e descrição."
    >
      {error && (
        <p className="rounded-xl bg-danger/10 px-3 py-2 text-sm text-danger">{error}</p>
      )}

      <ul className="divide-y divide-line overflow-hidden rounded-xl border border-line bg-white">
        {sorted.map((f) => (
          <li key={f.id}>
            <button
              type="button"
              onClick={() => setEditingId(f.id)}
              className="flex w-full items-center gap-3 px-3 py-2.5 text-left transition hover:bg-lime-soft/40"
            >
              <span className="flex h-11 w-16 shrink-0 items-center justify-center overflow-hidden rounded-lg border border-line bg-sand">
                {f.photoUrl ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={f.photoUrl} alt="" className="h-full w-full object-cover" />
                ) : (
                  <span className="text-[10px] font-medium text-muted">Sem foto</span>
                )}
              </span>
              <span className="min-w-0 flex-1">
                <span className="block truncate text-sm font-semibold text-ink">{f.name}</span>
                <span className="block text-xs tabular-nums text-muted">
                  {f.hourlyPriceCents !== null
                    ? `${formatBRL(f.hourlyPriceCents)} por hora`
                    : "Valor a combinar"}
                </span>
              </span>
              {!f.active && <Badge tone="muted">Inativo</Badge>}
              <span className="text-sm font-semibold text-turf">Editar</span>
            </button>
          </li>
        ))}
      </ul>

      <form onSubmit={addField} className="flex flex-wrap items-end gap-3">
        <Input
          label="Novo campo"
          name="name"
          placeholder="Ex: Campo 4"
          className="min-w-[12rem] flex-1"
          required
        />
        <Button type="submit" variant="secondary" disabled={pending}>
          Adicionar
        </Button>
      </form>

      {editing && (
        <FieldEditSheet
          key={editing.id}
          slug={slug}
          field={editing}
          canDelete={sorted.length > 1}
          onClose={() => setEditingId(null)}
        />
      )}
    </SettingsSection>
  );
}

function FieldEditSheet({
  slug,
  field,
  canDelete,
  onClose,
}: {
  slug: string;
  field: FieldDTO;
  canDelete: boolean;
  onClose: () => void;
}) {
  const [photoUrl, setPhotoUrl] = useState(field.photoUrl);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const [photoPending, startPhotoTransition] = useTransition();
  const inputRef = useRef<HTMLInputElement>(null);

  function onPick(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    setError(null);
    startPhotoTransition(async () => {
      try {
        const prepared = await shrinkFieldPhoto(file);
        if (!prepared) {
          setError("Não deu para ler essa foto. Use JPG, PNG ou WebP.");
          return;
        }
        const fd = new FormData();
        fd.append("photo", prepared, "foto");
        const result = await uploadFieldPhotoAction(slug, field.id, fd);
        if (!result.ok) setError(result.error);
        else setPhotoUrl(result.photoUrl);
      } catch {
        setError("Não foi possível enviar. Tente de novo.");
      }
    });
  }

  function onRemove() {
    setError(null);
    startPhotoTransition(async () => {
      try {
        const result = await removeFieldPhotoAction(slug, field.id);
        if (!result.ok) setError(result.error);
        else setPhotoUrl(null);
      } catch {
        setError("Não foi possível remover. Tente de novo.");
      }
    });
  }

  function onSave(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setError(null);
    const fd = new FormData(e.currentTarget);
    startTransition(async () => {
      const result = await updateFieldAction(slug, field.id, fd);
      if (!result.ok) setError(result.error);
      else onClose();
    });
  }

  function toggleActive() {
    setError(null);
    startTransition(async () => {
      const result = await toggleFieldActiveAction(slug, field.id, !field.active);
      if (!result.ok) setError(result.error);
    });
  }

  function remove() {
    if (!confirm(`Excluir permanentemente o campo "${field.name}"? Esta ação não pode ser desfeita.`)) {
      return;
    }
    setError(null);
    startTransition(async () => {
      const result = await deleteFieldAction(slug, field.id);
      if (!result.ok) setError(result.error);
      else onClose();
    });
  }

  return (
    <Sheet title={field.name} onClose={onClose}>
      <div className="space-y-4">
        <div className="space-y-2">
          <p className="text-sm font-semibold text-ink">Foto do campo</p>
          <div className="flex flex-wrap items-center gap-3">
            <div className="flex aspect-[16/9] w-36 shrink-0 items-center justify-center overflow-hidden rounded-xl border border-line bg-white">
              {photoUrl ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={photoUrl} alt={`Foto do ${field.name}`} className="h-full w-full object-cover" />
              ) : (
                <span className="text-xs text-muted">Sem foto</span>
              )}
            </div>
            <div className="flex flex-wrap gap-2">
              <Button
                type="button"
                variant="secondary"
                disabled={photoPending}
                onClick={() => inputRef.current?.click()}
              >
                {photoPending ? "Enviando…" : photoUrl ? "Trocar foto" : "Escolher foto"}
              </Button>
              {photoUrl && (
                <Button type="button" variant="ghost" disabled={photoPending} onClick={onRemove}>
                  Remover
                </Button>
              )}
            </div>
          </div>
          <input
            ref={inputRef}
            type="file"
            accept="image/jpeg,image/png,image/webp"
            className="hidden"
            onChange={onPick}
          />
          <p className="text-xs text-muted">A foto é salva assim que você escolhe.</p>
        </div>

        <form onSubmit={onSave} className="space-y-3 border-t border-line pt-4">
          <Input label="Nome" name="name" defaultValue={field.name} maxLength={60} required />
          <Input
            label="Valor por hora (R$)"
            name="hourlyPrice"
            inputMode="decimal"
            placeholder="Ex: 100 ou 120,50"
            defaultValue={centsToInput(field.hourlyPriceCents)}
            hint="Deixe vazio para mostrar “a combinar”."
          />
          <Textarea
            label="Descrição para o cliente"
            name="description"
            defaultValue={field.description ?? ""}
            maxLength={FIELD_DESCRIPTION_MAX}
            rows={3}
            placeholder="Ex: Society 7x7, grama sintética, coberto e iluminado. 40 x 20 m."
            hint="Aparece para quem reserva pelo link."
          />
          {error && (
            <p className="rounded-xl bg-danger/10 px-3 py-2 text-sm text-danger">{error}</p>
          )}
          <Button type="submit" className="w-full" disabled={pending}>
            {pending ? "Salvando…" : "Salvar"}
          </Button>
        </form>

        <div className="space-y-2 border-t border-line pt-4">
          <p className="text-xs text-muted">
            {field.active
              ? "Campo inativo não aparece para marcar horários."
              : "Este campo está inativo."}
          </p>
          <div className="flex flex-wrap gap-2">
            <Button type="button" variant="ghost" disabled={pending} onClick={toggleActive}>
              {field.active ? "Desativar campo" : "Reativar campo"}
            </Button>
            {!field.active && (
              <Button
                type="button"
                variant="danger"
                disabled={pending || !canDelete}
                onClick={remove}
              >
                Excluir
              </Button>
            )}
          </div>
        </div>
      </div>
    </Sheet>
  );
}

function SaveFeedback({ error, ok }: { error: string | null; ok: boolean }) {
  if (error) return <p className="rounded-xl bg-danger/10 px-3 py-2 text-sm text-danger">{error}</p>;
  if (ok) return <p className="rounded-xl bg-lime-soft px-3 py-2 text-sm text-turf">Salvo.</p>;
  return null;
}

function PublicLinkCard({ venue, slug }: { venue: VenueDTO; slug: string }) {
  const [origin, setOrigin] = useState("");
  const [copied, setCopied] = useState(false);
  const publicPath = `/a/${slug}/reservar`;
  const publicUrl = `${origin}${publicPath}`;

  useEffect(() => setOrigin(window.location.origin), []);

  async function copyLink() {
    try {
      await navigator.clipboard.writeText(publicUrl);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      setCopied(false);
    }
  }

  if (!venue.publicBookingEnabled) {
    return (
      <section className="rounded-2xl border border-dashed border-line bg-white/50 p-4 sm:p-5">
        <div className="flex items-center justify-between gap-3">
          <h2 className="font-display text-lg font-bold text-ink">Seu link de reservas</h2>
          <Badge tone="muted">Desligado</Badge>
        </div>
        <p className="mt-1 text-sm text-muted">
          Ligue em <strong className="text-ink">Reserva pelo link e Pix</strong>, mais abaixo, para
          seus clientes marcarem sozinhos.
        </p>
      </section>
    );
  }

  return (
    <section className="space-y-3 rounded-2xl bg-turf-deep p-4 text-on-turf sm:p-5">
      <div className="flex items-center justify-between gap-3">
        <h2 className="font-display text-lg font-bold">Seu link de reservas</h2>
        <span className="rounded-full bg-lime px-2.5 py-0.5 text-xs font-bold text-turf-deep">
          Ligado
        </span>
      </div>
      <p className="break-all rounded-lg bg-white/10 px-3 py-2 font-mono text-xs">{publicUrl}</p>
      <div className="flex gap-2">
        <button
          type="button"
          onClick={copyLink}
          className="inline-flex flex-1 items-center justify-center rounded-xl bg-lime px-4 py-2.5 text-sm font-bold text-turf-deep transition hover:brightness-95"
        >
          {copied ? "Copiado" : "Copiar link"}
        </button>
        <a
          href={publicPath}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex flex-1 items-center justify-center rounded-xl border border-white/25 px-4 py-2.5 text-sm font-semibold transition hover:bg-white/10"
        >
          Abrir
        </a>
      </div>
      <p className="text-xs text-on-turf/70">Coloque na bio do Instagram e no WhatsApp da arena.</p>
    </section>
  );
}

function VenueInfoSettings({ venue, slug }: { venue: VenueDTO; slug: string }) {
  const [error, setError] = useState<string | null>(null);
  const [ok, setOk] = useState(false);
  const [pending, startTransition] = useTransition();

  function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setError(null);
    setOk(false);
    const fd = new FormData(e.currentTarget);
    startTransition(async () => {
      const result = await updateVenueInfoAction(slug, fd);
      if (!result.ok) setError(result.error);
      else setOk(true);
    });
  }

  return (
    <SettingsSection title="Dados da arena">
      <VenueLogoSettings slug={slug} logoUrl={venue.logoUrl} />

      <form onSubmit={onSubmit} className="space-y-3 border-t border-line pt-4">
        <Input label="Nome" name="name" defaultValue={venue.name} required />
        <Input label="Telefone" name="phone" defaultValue={venue.phone || ""} />
        <Input label="Endereço" name="address" defaultValue={venue.address || ""} />
        <div className="grid grid-cols-2 gap-3">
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
        </div>
        <SaveFeedback error={error} ok={ok} />
        <Button type="submit" disabled={pending}>
          {pending ? "Salvando…" : "Salvar dados"}
        </Button>
      </form>
    </SettingsSection>
  );
}

function BrandColorSettings({ venue, slug }: { venue: VenueDTO; slug: string }) {
  // null = cores padrão do sistema.
  const [color, setColor] = useState<string | null>(venue.brandColor);
  const [error, setError] = useState<string | null>(null);
  const [ok, setOk] = useState(false);
  const [suggesting, startSuggest] = useTransition();
  const [pending, startTransition] = useTransition();

  const theme = color ? brandTheme(color) : DEFAULT_THEME;
  const dirty = color !== venue.brandColor;

  function pick(next: string | null) {
    setColor(next);
    setError(null);
    setOk(false);
  }

  function suggest() {
    setError(null);
    setOk(false);
    startSuggest(async () => {
      const result = await suggestBrandColorAction(slug);
      if (!result.ok) setError(result.error);
      else setColor(result.color);
    });
  }

  function save() {
    setError(null);
    setOk(false);
    startTransition(async () => {
      const result = await updateBrandColorAction(slug, color);
      if (!result.ok) setError(result.error);
      else setOk(true);
    });
  }

  return (
    <SettingsSection
      title="Cor da página de reserva"
      description="Deixe o link com a cara da sua arena. Ajustamos o tom para o texto continuar fácil de ler."
    >
      <div className="flex flex-wrap items-center gap-2">
        <label className="inline-flex cursor-pointer items-center gap-2 rounded-xl border border-line bg-white px-3 py-2 text-sm font-semibold text-ink">
          <input
            type="color"
            value={color ?? DEFAULT_BRAND_COLOR}
            onChange={(e) => pick(e.target.value)}
            className="h-6 w-8 cursor-pointer rounded border-0 bg-transparent p-0"
          />
          {color ? color.toUpperCase() : "Padrão"}
        </label>
        {venue.logoUrl && (
          <button
            type="button"
            onClick={suggest}
            disabled={suggesting}
            className="rounded-xl border border-line bg-white px-3 py-2 text-sm font-semibold text-ink transition hover:bg-lime-soft/60 disabled:opacity-60"
          >
            {suggesting ? "Lendo o logo…" : "Usar cor do logo"}
          </button>
        )}
        {color && (
          <button
            type="button"
            onClick={() => pick(null)}
            className="rounded-xl px-3 py-2 text-sm font-semibold text-muted transition hover:text-ink"
          >
            Voltar ao padrão
          </button>
        )}
      </div>

      <div
        aria-hidden
        className="space-y-3 rounded-2xl border border-line p-4"
        style={{
          backgroundColor: "#f6f5f2",
          backgroundImage: `radial-gradient(ellipse 80% 60% at 10% -10%, color-mix(in srgb, ${theme.turf} 14%, transparent), transparent 60%)`,
        }}
      >
        <div className="flex items-center gap-3">
          {venue.logoUrl && (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={venue.logoUrl}
              alt=""
              className="h-10 w-10 shrink-0 rounded-xl border border-line bg-white object-contain"
            />
          )}
          <div className="min-w-0">
            <p className="text-[10px] font-semibold uppercase tracking-wide" style={{ color: theme.turf }}>
              Reservar horário
            </p>
            <p className="truncate font-display text-base font-bold text-ink">{venue.name}</p>
          </div>
        </div>
        <div className="grid grid-cols-4 gap-1.5">
          {["18:00", "19:00", "20:00", "21:00"].map((t, i) => (
            <span
              key={t}
              className="rounded-lg border px-1 py-1.5 text-center text-xs font-semibold tabular-nums"
              style={
                i === 1
                  ? { backgroundColor: theme.turf, borderColor: theme.turf, color: "#f5f7f4" }
                  : {
                      backgroundColor: "#ffffff",
                      borderColor: `color-mix(in srgb, ${theme.turf} 25%, transparent)`,
                      color: theme.turf,
                    }
              }
            >
              {t}
            </span>
          ))}
        </div>
        <div
          className="rounded-xl border p-2.5"
          style={{
            backgroundColor: `color-mix(in srgb, ${theme.limeSoft} 60%, transparent)`,
            borderColor: `color-mix(in srgb, ${theme.turf} 30%, transparent)`,
          }}
        >
          <p className="text-sm font-bold" style={{ color: theme.turfDeep }}>
            Campo 1 · 19:00 – 20:00
          </p>
          <span
            className="mt-2 inline-flex rounded-lg px-2.5 py-1 text-xs font-bold"
            style={{ backgroundColor: theme.lime, color: theme.turfDeep }}
          >
            Pagar com Pix
          </span>
        </div>
      </div>

      <SaveFeedback error={error} ok={ok} />
      <Button type="button" onClick={save} disabled={pending || !dirty}>
        {pending ? "Salvando…" : "Salvar cor"}
      </Button>
    </SettingsSection>
  );
}

function PublicBookingSettings({ venue, slug }: { venue: VenueDTO; slug: string }) {
  const [error, setError] = useState<string | null>(null);
  const [ok, setOk] = useState(false);
  const [pending, startTransition] = useTransition();
  const [publicEnabled, setPublicEnabled] = useState(venue.publicBookingEnabled);

  function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setError(null);
    setOk(false);
    const fd = new FormData(e.currentTarget);
    startTransition(async () => {
      const result = await updateVenuePublicBookingAction(slug, fd);
      if (!result.ok) setError(result.error);
      else setOk(true);
    });
  }

  return (
    <SettingsSection
      title="Reserva pelo link e Pix"
      description="Regras para o cliente que marca sozinho e a chave para ele pagar."
    >
      <form onSubmit={onSubmit} className="space-y-3">
        <label className="flex cursor-pointer items-center gap-2.5 text-sm font-medium text-ink">
          <input
            type="checkbox"
            name="publicBookingEnabled"
            checked={publicEnabled}
            onChange={(e) => setPublicEnabled(e.target.checked)}
            className="h-4 w-4 accent-[var(--turf)]"
          />
          Aceitar reservas pelo link
        </label>

        {/* Escondido (não removido) para os campos continuarem indo no envio. */}
        <div className={publicEnabled ? "space-y-3" : "hidden"}>
          <Select
            label="Antecedência mínima para reservar"
            name="publicMinNoticeMinutes"
            defaultValue={String(venue.publicMinNoticeMinutes)}
          >
            <option value="30">30 min</option>
            <option value="60">1 hora</option>
            <option value="120">2 horas</option>
            <option value="180">3 horas</option>
            <option value="300">5 horas</option>
            <option value="720">12 horas</option>
            <option value="1440">24 horas</option>
            <option value="2880">48 horas</option>
          </Select>

          <PixSettings venue={venue} />
        </div>

        <SaveFeedback error={error} ok={ok} />
        <Button type="submit" disabled={pending}>
          {pending ? "Salvando…" : "Salvar"}
        </Button>
      </form>
    </SettingsSection>
  );
}

const LOGO_SHRINK_MAX_SIDE = 1024;

async function resizeToJpeg(file: File, maxSide: number, quality: number): Promise<Blob | null> {
  try {
    const bitmap = await createImageBitmap(file);
    const scale = Math.min(1, maxSide / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(bitmap.width * scale);
    canvas.height = Math.round(bitmap.height * scale);
    const ctx = canvas.getContext("2d");
    if (!ctx) return null;
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    bitmap.close();
    return await new Promise((resolve) => canvas.toBlob(resolve, "image/jpeg", quality));
  } catch {
    return null;
  }
}

/** Fotos grandes do celular passam do limite do envio; reduz no aparelho antes de mandar. */
async function shrinkLogo(file: File): Promise<Blob | null> {
  if (file.size <= LOGO_MAX_UPLOAD_BYTES) return file;
  return resizeToJpeg(file, LOGO_SHRINK_MAX_SIDE, 0.9);
}

async function shrinkFieldPhoto(file: File): Promise<Blob | null> {
  const first = await resizeToJpeg(file, 1600, 0.85);
  if (!first || first.size <= FIELD_PHOTO_MAX_UPLOAD_BYTES) return first;
  return resizeToJpeg(file, 1280, 0.72);
}

function VenueLogoSettings({ slug, logoUrl }: { slug: string; logoUrl: string | null }) {
  const [url, setUrl] = useState(logoUrl);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const inputRef = useRef<HTMLInputElement>(null);

  function onPick(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    setError(null);
    startTransition(async () => {
      try {
        const prepared = await shrinkLogo(file);
        if (!prepared) {
          setError("Não deu para ler essa imagem. Use JPG, PNG ou WebP.");
          return;
        }
        const fd = new FormData();
        fd.append("logo", prepared, "logo");
        const result = await uploadVenueLogoAction(slug, fd);
        if (!result.ok) setError(result.error);
        else setUrl(result.logoUrl);
      } catch {
        setError("Não foi possível enviar. Tente de novo.");
      }
    });
  }

  function onRemove() {
    setError(null);
    startTransition(async () => {
      try {
        await removeVenueLogoAction(slug);
        setUrl(null);
      } catch {
        setError("Não foi possível remover. Tente de novo.");
      }
    });
  }

  return (
    <div className="space-y-2">
      <p className="text-sm font-semibold text-ink">Logo da arena</p>
      <div className="flex items-center gap-3">
        <div className="flex h-16 w-16 shrink-0 items-center justify-center overflow-hidden rounded-2xl border border-line bg-white">
          {url ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={url} alt="Logo atual" className="h-full w-full object-contain" />
          ) : (
            <span className="text-xs text-muted">Sem logo</span>
          )}
        </div>
        <div className="flex flex-wrap gap-2">
          <Button
            type="button"
            variant="secondary"
            disabled={pending}
            onClick={() => inputRef.current?.click()}
          >
            {pending ? "Enviando…" : url ? "Trocar" : "Escolher imagem"}
          </Button>
          {url && (
            <Button type="button" variant="ghost" disabled={pending} onClick={onRemove}>
              Remover
            </Button>
          )}
        </div>
      </div>
      <input
        ref={inputRef}
        type="file"
        accept="image/jpeg,image/png,image/webp"
        className="hidden"
        onChange={onPick}
      />
      {error && <p className="text-xs text-danger">{error}</p>}
    </div>
  );
}

const PIX_KEY_PLACEHOLDER: Record<PixKeyType, string> = {
  cpf: "000.000.000-00",
  cnpj: "00.000.000/0000-00",
  phone: "(62) 99999-0000",
  email: "financeiro@arena.com",
  random: "123e4567-e89b-12d3-a456-426614174000",
};

function PixSettings({ venue }: { venue: VenueDTO }) {
  const pix = venue.pix;
  const [keyType, setKeyType] = useState<string>(pix?.keyType ?? "");

  return (
    <div className="space-y-3 border-t border-line pt-3">
      <div>
        <p className="text-sm font-semibold text-ink">Pix para o cliente</p>
        <p className="text-xs text-muted">Deixe em branco para não mostrar Pix.</p>
      </div>
      <div className="grid gap-3 sm:grid-cols-[10rem_1fr]">
        <Select
          label="Tipo da chave"
          name="pixKeyType"
          value={keyType}
          onChange={(e) => setKeyType(e.target.value)}
        >
          <option value="">Selecione</option>
          {PIX_KEY_TYPES.map((t) => (
            <option key={t.value} value={t.value}>
              {t.label}
            </option>
          ))}
        </Select>
        <Input
          label="Chave Pix"
          name="pixKey"
          defaultValue={pix?.key && pix.keyType ? formatPixKey(pix.keyType, pix.key) : ""}
          placeholder={isPixKeyType(keyType) ? PIX_KEY_PLACEHOLDER[keyType] : "Escolha o tipo ao lado"}
          maxLength={100}
          autoComplete="off"
        />
      </div>
      <div className="grid gap-3 sm:grid-cols-[1fr_10rem]">
        <Input
          label="Nome do titular"
          name="pixReceiverName"
          defaultValue={pix?.receiverName ?? ""}
          maxLength={PIX_RECEIVER_NAME_MAX}
          hint={`Como está no banco (até ${PIX_RECEIVER_NAME_MAX} letras).`}
        />
        <Input
          label="Cidade"
          name="pixCity"
          defaultValue={pix?.city ?? ""}
          maxLength={PIX_CITY_MAX}
        />
      </div>
      {!venue.phone && (
        <p className="rounded-lg bg-sand px-3 py-2 text-xs text-ink">
          Preencha o <strong>Telefone</strong> da arena, acima, para o cliente conseguir mandar o
          comprovante pelo WhatsApp.
        </p>
      )}
    </div>
  );
}

const WEEKDAYS = [
  { value: 0, label: "Domingo" },
  { value: 1, label: "Segunda" },
  { value: 2, label: "Terça" },
  { value: 3, label: "Quarta" },
  { value: 4, label: "Quinta" },
  { value: 5, label: "Sexta" },
  { value: 6, label: "Sábado" },
];

function SeriesScheduleFields({
  fields,
  times,
  initial,
}: {
  fields: FieldDTO[];
  times: string[];
  initial: {
    fieldId?: string;
    weekday: string;
    start: string;
    end: string;
    paymentMethod: string;
    priceCents: number | null;
  };
}) {
  const [fieldId, setFieldId] = useState(initial.fieldId);
  const [startStr, setStartStr] = useState(initial.start);
  const [endStr, setEndStr] = useState(initial.end);
  const suggestedPrice = priceForDuration(
    fields.find((f) => f.id === fieldId)?.hourlyPriceCents ?? null,
    Math.max(0, timeStrToMinute(endStr) - timeStrToMinute(startStr)),
  );

  return (
    <>
      <Select
        label="Campo"
        name="fieldId"
        defaultValue={initial.fieldId}
        onChange={(e) => setFieldId(e.target.value)}
        required
      >
        {fields.map((f) => (
          <option key={f.id} value={f.id}>
            {f.name}
          </option>
        ))}
      </Select>
      <Select label="Dia da semana" name="weekday" defaultValue={initial.weekday} required>
        {WEEKDAYS.map((d) => (
          <option key={d.value} value={d.value}>
            {d.label}
          </option>
        ))}
      </Select>
      <div className="grid grid-cols-2 gap-2.5">
        <Select
          label="Início"
          name="startTime"
          defaultValue={initial.start}
          onChange={(e) => setStartStr(e.target.value)}
          required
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
          defaultValue={initial.end}
          onChange={(e) => setEndStr(e.target.value)}
          required
        >
          {times.slice(1).map((t) => (
            <option key={t} value={t}>
              {t}
            </option>
          ))}
        </Select>
      </div>
      <div className="grid grid-cols-2 gap-2.5">
        <PriceInput
          suggestedCents={suggestedPrice}
          initialCents={initial.priceCents}
          label="Valor por jogo (R$)"
        />
        <Select label="Pagamento" name="paymentMethod" defaultValue={initial.paymentMethod}>
          {PAYMENT_METHODS.map((m) => (
            <option key={m.value} value={m.value}>
              {m.label}
            </option>
          ))}
        </Select>
      </div>
    </>
  );
}

export function AdminMensalistasPanel({
  series,
  slug,
  fields,
  venue,
  canEdit = false,
}: {
  series: WeeklySeriesDTO[];
  slug: string;
  fields: FieldDTO[];
  venue: VenueDTO;
  canEdit?: boolean;
}) {
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const [confirmId, setConfirmId] = useState<string | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);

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
      [...series].sort(
        (a, b) => a.weekday - b.weekday || a.startMinute - b.startMinute || a.fieldName.localeCompare(b.fieldName),
      ),
    [series],
  );

  const confirming = sorted.find((s) => s.id === confirmId) || null;
  const editing = sorted.find((s) => s.id === editingId) || null;
  const defaultStart = minuteToTime(venue.openHour * 60);
  const defaultEnd = minuteToTime(Math.min((venue.openHour + 1) * 60, venue.closeHour * 60));
  const defaultWeekday = String(new Date().getDay());

  function endSeries(seriesId: string) {
    setError(null);
    startTransition(async () => {
      const result = await endWeeklySeriesAction(slug, seriesId);
      if (!result.ok) {
        setError(result.error);
        return;
      }
      setConfirmId(null);
    });
  }

  function saveSeries(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!editing) return;
    const fd = new FormData(e.currentTarget);
    fd.set("seriesId", editing.id);
    fd.set("startMinute", String(timeToMinute(String(fd.get("startTime") || "00:00"))));
    fd.set("endMinute", String(timeToMinute(String(fd.get("endTime") || "00:00"))));
    fd.delete("startTime");
    fd.delete("endTime");
    setError(null);
    startTransition(async () => {
      const result = await updateWeeklySeriesAction(slug, fd);
      if (!result.ok) {
        setError(result.error);
        return;
      }
      setEditingId(null);
    });
  }

  function createSeries(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const fd = new FormData(e.currentTarget);
    fd.set("startMinute", String(timeToMinute(String(fd.get("startTime") || "00:00"))));
    fd.set("endMinute", String(timeToMinute(String(fd.get("endTime") || "00:00"))));
    fd.delete("startTime");
    fd.delete("endTime");
    setError(null);
    startTransition(async () => {
      const result = await createWeeklySeriesAction(slug, fd);
      if (!result.ok) {
        setError(result.error);
        return;
      }
      setCreating(false);
    });
  }

  return (
    <div className="space-y-4 animate-fade-up" style={{ animationDelay: "60ms" }}>
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h2 className="font-display text-xl font-bold text-ink">Mensalistas</h2>
          {sorted.length > 0 && (
            <p className="mt-0.5 text-sm text-muted">
              <span className="font-semibold text-ink">{sorted.length}</span>{" "}
              {sorted.length === 1 ? "mensalista ativo" : "mensalistas ativos"}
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
            + Mensalista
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
            ? "Nenhum mensalista ativo. Use “+ Mensalista” para cadastrar."
            : "Nenhum mensalista ativo."}
        </p>
      ) : (
        <ul className="space-y-3">
          {sorted.map((s) => (
            <li
              key={s.id}
              className="rounded-2xl border border-line bg-white/70 p-4"
            >
              <div className="flex flex-wrap items-center gap-2">
                <p className="font-display text-base font-bold text-ink">{s.responsibleName}</p>
                <MensalistaTag />
              </div>
              <p className="mt-1 text-sm text-muted">
                {`${weekdayName(s.weekday)}s`} · {minuteToTime(s.startMinute)}–
                {minuteToTime(s.endMinute)} · {s.fieldName}
                {s.priceCents !== null && ` · ${formatBRL(s.priceCents)}`}
              </p>
              <p className="mt-0.5 text-xs text-muted">{s.customerPhone}</p>
              <p className="mt-1 text-xs text-muted/80">
                {s.notes?.trim() ? s.notes : "Sem observações"}
              </p>
              {canEdit && (
                <div className="mt-3 flex flex-wrap gap-2">
                  <Button
                    type="button"
                    variant="primary"
                    disabled={pending}
                    onClick={() => {
                      setError(null);
                      setEditingId(s.id);
                    }}
                  >
                    Editar…
                  </Button>
                  <Button
                    type="button"
                    variant="secondary"
                    disabled={pending}
                    onClick={() => setConfirmId(s.id)}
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
        <Sheet onClose={() => !pending && setCreating(false)} title="Novo mensalista">
          <form onSubmit={createSeries} className="space-y-2.5">
            <Input label="Responsável" name="responsibleName" required autoFocus />
            <PhoneInput label="Telefone" name="customerPhone" required />
            <SeriesScheduleFields
              fields={activeFields}
              times={times}
              initial={{
                fieldId: activeFields[0]?.id,
                weekday: defaultWeekday,
                start: defaultStart,
                end: defaultEnd,
                paymentMethod: "unpaid",
                priceCents: null,
              }}
            />
            <Textarea label="Observações (opcional)" name="notes" />
            <div className="flex gap-2 pt-1">
              <Button
                type="button"
                variant="secondary"
                className="flex-1"
                disabled={pending}
                onClick={() => setCreating(false)}
              >
                Cancelar
              </Button>
              <Button type="submit" className="flex-1" disabled={pending}>
                {pending ? "Salvando…" : "Cadastrar"}
              </Button>
            </div>
          </form>
        </Sheet>
      )}

      {canEdit && editing && (
        <Sheet onClose={() => !pending && setEditingId(null)} title="Editar mensalista">
          <form onSubmit={saveSeries} className="space-y-2.5">
            <Input
              label="Responsável"
              name="responsibleName"
              required
              defaultValue={editing.responsibleName}
            />
            <PhoneInput
              label="Telefone"
              name="customerPhone"
              required
              defaultValue={editing.customerPhone}
            />
            <SeriesScheduleFields
              fields={activeFields}
              times={times}
              initial={{
                fieldId: editing.fieldId,
                weekday: String(editing.weekday),
                start: minuteToTime(editing.startMinute),
                end: minuteToTime(editing.endMinute),
                paymentMethod: editing.paymentMethod || "unpaid",
                priceCents: editing.priceCents,
              }}
            />
            <Textarea
              label="Observações (opcional)"
              name="notes"
              defaultValue={editing.notes ?? undefined}
            />
            <p className="text-xs text-muted">Vale para as próximas semanas.</p>
            <div className="flex gap-2 pt-1">
              <Button
                type="button"
                variant="secondary"
                className="flex-1"
                disabled={pending}
                onClick={() => setEditingId(null)}
              >
                Voltar
              </Button>
              <Button type="submit" className="flex-1" disabled={pending}>
                {pending ? "Salvando…" : "Salvar"}
              </Button>
            </div>
          </form>
        </Sheet>
      )}

      {canEdit && confirming && (
        <Sheet onClose={() => !pending && setConfirmId(null)} title="Encerrar mensalista?">
          <div className="space-y-3">
            <p className="text-sm leading-relaxed text-ink">
              Encerra <span className="font-semibold">{confirming.responsibleName}</span> (
              {`${weekdayName(confirming.weekday)}s`} · {confirming.fieldName} ·{" "}
              {minuteToTime(confirming.startMinute)}–{minuteToTime(confirming.endMinute)}). Marcações
              futuras desta série serão canceladas.
            </p>
            <div className="flex gap-2">
              <Button
                type="button"
                variant="secondary"
                className="flex-1"
                disabled={pending}
                onClick={() => setConfirmId(null)}
              >
                Voltar
              </Button>
              <Button
                type="button"
                variant="danger"
                className="flex-1"
                disabled={pending}
                onClick={() => endSeries(confirming.id)}
              >
                {pending ? "Encerrando…" : "Encerrar"}
              </Button>
            </div>
          </div>
        </Sheet>
      )}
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
    <div className="space-y-5 animate-fade-up" style={{ animationDelay: "60ms" }}>
      {venue.publicBookingAvailable && <PublicLinkCard venue={venue} slug={slug} />}
      <AdminFields fields={fields} slug={slug} />
      <VenueInfoSettings venue={venue} slug={slug} />
      {venue.publicBookingAvailable && <BrandColorSettings venue={venue} slug={slug} />}
      {venue.publicBookingAvailable && <PublicBookingSettings venue={venue} slug={slug} />}
    </div>
  );
}
