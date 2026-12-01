"use client";

import {
  useEffect,
  useMemo,
  useState,
  useTransition,
  type FormEvent,
} from "react";
import { createPortal } from "react-dom";
import { Badge, Button, Input, Select, Textarea } from "./ui";
import { CustomerFields } from "./customer-fields";
import { WhatsAppIcon } from "./whatsapp-icon";
import { ClassStudents, classStudentActions } from "./class-students";
import { DayUseSessionCheckIns } from "./admin-day-use";
import { AgendaGrid } from "./agenda-grid";
import { PAY_STATE_LABEL, bookingPayState, type BookingPayState } from "@/lib/booking-payment";
import type { DayUseBoard } from "@/lib/day-use";
import type { ClassGroupDTO } from "./admin-classes";
import {
  minuteToTime,
  timeToMinute,
  generateTimeOptions,
  computeFreeGaps,
  formatCompactDateLabel,
  formatShortDate,
  hasEnded,
  weekdayName,
} from "@/lib/time";
import {
  cancelBookingAction,
  confirmPublicBookingAction,
  createBookingAction,
  createWeeklySeriesAction,
  endWeeklySeriesAction,
  markBookingPaidAction,
  setBookingNotRealizedAction,
  unmarkBookingPaidAction,
  updateBookingAction,
  updateWeeklySeriesAction,
} from "@/lib/actions";
import type { FieldCategory } from "@/lib/field-category";
import {
  SAND_SPORTS,
  SAND_SPORT_LABEL,
  ballOfferFor,
  normalizeSandSport,
  sandSportLabel,
  toVenueBallSettings,
} from "@/lib/ball-rental";
import { CLASS_MODALITY_LABEL, normalizeClassModality } from "@/lib/class-modality";
import { PAYMENT_METHODS, paymentMethodLabel } from "@/lib/payment";
import { centsToInput, formatBRL } from "@/lib/money";
import { whatsappHref } from "@/lib/whatsapp";
import type { BlockedMensalista } from "@/lib/weekly";
import type { BlockedClass } from "@/lib/classes";
import type { ShiftNotice } from "@/lib/notice-shifts";
import type { PublicSlotRules } from "@/lib/public-slot-rules";
import { closedRangesFor, closureAppliesTo, closureRange, type ClosureRule } from "@/lib/closures";
import type { ComandaSummary } from "@/lib/comandas";
import type { CustomerFlag } from "@/lib/customers";
import { hoursOnDate, type WeekHours } from "@/lib/venue-hours";
import { bookingPrice, type PriceTable, type VenuePricing } from "@/lib/pricing";

const CATEGORY_SCOPE: Record<FieldCategory, { group: string; all: string }> = {
  futebol: { group: "Futebol", all: "Todo o futebol" },
  areia: { group: "Areia", all: "Toda a areia" },
  evento: { group: "Eventos", all: "Todos os eventos" },
};

export type FieldDTO = {
  id: string;
  name: string;
  sortOrder: number;
  active: boolean;
  hourlyPriceCents: number | null;
  /** Campo de futebol: tabela de preços (null = só o valor por hora) */
  priceTable: PriceTable | null;
  description: string | null;
  category: FieldCategory;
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
  /** not_required | awaiting_payment | paid | failed */
  paymentStatus: string;
  status: string;
  recurrence: string;
  seriesId: string | null;
  source: string;
  priceCents: number | null;
  ballRentalCents: number | null;
  sandSport: string | null;
  awaitingConfirmation: boolean;
  notRealized: boolean;
  fieldName?: string;
  /** Marcação de um evento (customerName = nome do evento) */
  eventId?: string | null;
  /** Aula de uma turma */
  classId?: string | null;
  /** Período de day use */
  dayUseSessionId?: string | null;
  /** Módulo Clientes: o que aconteceu na última reserva anterior da pessoa */
  historyFlag?: CustomerFlag | null;
  /** Usuário do painel que marcou (null = pelo link, turma, evento ou reserva antiga) */
  createdByName?: string | null;
  /** Quem marcou "Recebi o pagamento" (null = Mercado Pago ou não pago) */
  paidByName?: string | null;
};

export type VenueDTO = {
  id: string;
  name: string;
  slug: string;
  phone: string | null;
  address: string | null;
  openHour: number;
  closeHour: number;
  /** Horário de cada dia da semana (0 = domingo); null = não abre */
  weekHours: WeekHours;
  /** Como a arena cobra: preço por hora ou, com "Preços detalhados", as tabelas */
  pricing: VenuePricing;
  publicMinNotice: ShiftNotice;
  /** Horário quebrado na reserva pelo link (início em hora e meia, duração de 1h30) */
  publicSlotRules: PublicSlotRules;
  /** Turmas cobradas pela arena: dias de tolerância depois do vencimento */
  classGraceDays: number;
  /** "Recebi o pagamento" vale a partir deste dia; antes, a marcação conta como paga */
  paymentTrackingSince: string;
  publicBookingEnabled: boolean;
  publicBookingAvailable: boolean;
  logoUrl: string | null;
  brandColor: string | null;
  ballRental: {
    futebolCents: number | null;
    voleiCents: number | null;
    futevoleiCents: number | null;
  };
  pix: {
    keyType: string | null;
    key: string | null;
    receiverName: string | null;
    city: string | null;
  } | null;
  /** none | pix_static | mercadopago */
  publicChargeMode: "none" | "pix_static" | "mercadopago";
  /** Só dono: se há token MP salvo (nunca o token em si). */
  mpConfigured: boolean;
  mpTokenHint: string | null;
};

export type PendingPublicDTO = {
  id: string;
  date: string;
  startMinute: number;
  endMinute: number;
  fieldName: string;
  responsibleName: string;
  customerPhone: string;
  paymentMethod: string;
  paymentStatus: string;
  priceCents: number | null;
  ballRentalCents: number | null;
  sandSport: string | null;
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

  if (!canConfirm || items.length === 0) return null;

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
        {items.map((b) => {
          const when = `${formatCompactDateLabel(b.date)} · ${minuteToTime(b.startMinute)}–${minuteToTime(b.endMinute)}`;
          const waMessage =
            b.paymentMethod === "pix"
              ? `Olá ${b.responsibleName}! Recebemos sua reserva pelo link: ${when} · ${b.fieldName}. Pode enviar o comprovante do Pix?`
              : `Olá ${b.responsibleName}! Sobre sua reserva pelo link: ${when} · ${b.fieldName}.`;
          return (
            <li key={b.id} className="rounded-xl border border-amber-200/80 bg-white/90 p-2.5">
              <div className="flex items-start justify-between gap-2">
                <p className="min-w-0 truncate text-sm font-bold text-ink">{b.responsibleName}</p>
                {b.priceCents !== null && (
                  <p className="shrink-0 text-sm font-bold tabular-nums text-ink">{formatBRL(b.priceCents)}</p>
                )}
              </div>
              <p className="mt-0.5 truncate text-xs text-muted">
                {when} · {b.fieldName} · {paymentMethodLabel(b.paymentMethod)}
                {sandSportLabel(b.sandSport) ? ` · ${sandSportLabel(b.sandSport)}` : ""}
                {b.ballRentalCents !== null ? " · com bola" : ""}
              </p>
              {b.paymentMethod === "pix" && (
                <p className="mt-1.5 text-xs text-amber-900">Confira o Pix no app do banco antes de confirmar.</p>
              )}
              {b.paymentMethod === "mercadopago" && b.paymentStatus === "awaiting_payment" && (
                <p className="mt-1.5 text-xs text-amber-900">
                  Aguardando pagamento no Mercado Pago — confirma sozinho quando cair.
                </p>
              )}
              {b.paymentMethod === "mercadopago" && b.paymentStatus === "failed" && (
                <p className="mt-1.5 text-xs text-danger">Pagamento no Mercado Pago não concluído.</p>
              )}
              <div className="mt-2 flex gap-2">
                <WhatsAppLink
                  phone={b.customerPhone}
                  label={b.responsibleName}
                  message={waMessage}
                  className="flex flex-1 items-center justify-center gap-1.5 rounded-lg border border-turf/20 bg-lime-soft/50 px-3 py-1.5 text-xs font-semibold text-turf transition hover:bg-lime-soft"
                />
                {b.date !== currentDate && (
                  <button
                    type="button"
                    onClick={() => onOpenDay(b.date)}
                    className="flex-1 rounded-lg border border-line bg-white px-3 py-1.5 text-xs font-semibold text-ink transition hover:bg-sand"
                  >
                    Ver no dia
                  </button>
                )}
                {canConfirm && b.paymentStatus !== "awaiting_payment" && (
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
          );
        })}
      </ul>
      {error && <p className="rounded-xl bg-danger/10 px-3 py-2 text-sm text-danger">{error}</p>}
    </div>
  );
}

function MensalistaTag() {
  return <Badge tone="lime">Mensalista</Badge>;
}

function TurmaTag() {
  return <Badge tone="lime">Turma</Badge>;
}

function EventTag() {
  return <Badge tone="lime">Evento</Badge>;
}

function DayUseTag() {
  return <Badge tone="lime">Day use</Badge>;
}

/** Evento usa uma comanda só para todos os espaços. */
function comandaKey(b: BookingDTO) {
  return b.eventId ? `evento:${b.eventId}` : b.id;
}

function ComandaTag({ summary }: { summary: ComandaSummary }) {
  return (
    <Badge tone={summary.status === "open" ? "warning" : "muted"}>
      Comanda {formatBRL(summary.totalCents)}
    </Badge>
  );
}

function PublicLinkTag() {
  return <Badge tone="default">Link</Badge>;
}

function BallRentalTag() {
  return <Badge tone="default">Com bola</Badge>;
}

function AwaitingConfirmationTag() {
  return <Badge tone="warning">A confirmar</Badge>;
}

function NotRealizedTag() {
  return <Badge tone="danger">Não pagou / não veio</Badge>;
}

function historyFlagWhat(flag: CustomerFlag) {
  return flag.kind === "cancelled" ? "cancelou" : "não pagou / não veio";
}

function HistoryFlagTag({ flag }: { flag: CustomerFlag }) {
  return (
    <Badge tone="warning">
      ⚠ Última vez: {historyFlagWhat(flag)} ({formatShortDate(flag.date)})
    </Badge>
  );
}

function PaymentTag({ method, paymentStatus }: { method: string; paymentStatus?: string }) {
  if (paymentStatus === "awaiting_payment") {
    return <Badge tone="default">Aguardando pagamento</Badge>;
  }
  if (paymentStatus === "paid") {
    return <Badge tone="lime">Pago · {paymentMethodLabel(method)}</Badge>;
  }
  if (paymentStatus === "failed") {
    return <Badge tone="default">Pagamento falhou</Badge>;
  }
  if (!method || method === "unpaid") {
    return <Badge tone="muted">A combinar</Badge>;
  }
  return <Badge tone="default">{paymentMethodLabel(method)}</Badge>;
}

/** Formas para "Recebi o pagamento" (sem "a combinar" e sem Mercado Pago, que confirma sozinho). */
const RECEIVED_METHOD_OPTIONS = PAYMENT_METHODS.filter((m) => m.value !== "unpaid" && m.value !== "mercadopago");

/** Toda marcação tem fundo de "ocupado"; a barra lateral mostra a situação do pagamento. */
const PAY_STATE_STYLE: Record<BookingPayState, { card: string; pill: string; icon: string; text: string }> = {
  paid: {
    card: "border-turf/15 border-l-[3px] border-l-turf bg-[#edf3ec]",
    pill: "bg-turf/10 text-turf",
    icon: "✓",
    text: "text-turf",
  },
  due: {
    card: "border-amber-200/80 border-l-[3px] border-l-amber-500 bg-[#fbf3df]",
    pill: "bg-amber-100 text-amber-900",
    icon: "⏱",
    text: "text-amber-800",
  },
  awaiting_online: {
    card: "border-amber-200/80 border-l-[3px] border-l-amber-500 bg-[#fbf3df]",
    pill: "bg-amber-100 text-amber-900",
    icon: "⏱",
    text: "text-amber-800",
  },
  missed: {
    card: "border-danger/20 border-l-[3px] border-l-danger bg-[#f8ebe8]",
    pill: "bg-danger/10 text-danger",
    icon: "✕",
    text: "text-danger",
  },
  none: { card: "border-turf/15 border-l-[3px] border-l-turf/45 bg-[#edf3ec]", pill: "", icon: "", text: "" },
};

/** "5h", "1h30", "45min" */
function bookingDuration(minutes: number) {
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  if (h === 0) return `${m}min`;
  return m === 0 ? `${h}h` : `${h}h${String(m).padStart(2, "0")}`;
}

function payStateLabel(b: BookingDTO, state: BookingPayState): string | null {
  if (state === "none") return null;
  if (state === "paid") {
    return b.paymentMethod && b.paymentMethod !== "unpaid"
      ? `${PAY_STATE_LABEL.paid} · ${paymentMethodLabel(b.paymentMethod)}`
      : PAY_STATE_LABEL.paid;
  }
  return PAY_STATE_LABEL[state];
}

/** "R$ 160,00 · Futevôlei · com bola"; sem situação de pagamento, mostra a forma combinada ("Pix"). */
function bookingPaymentLine(b: BookingDTO, state: BookingPayState, sport: string | null) {
  return [
    b.priceCents !== null ? formatBRL(b.priceCents) : null,
    state === "none" && b.paymentMethod !== "unpaid" ? paymentMethodLabel(b.paymentMethod) : null,
    sport,
    b.ballRentalCents !== null ? "com bola" : null,
  ]
    .filter(Boolean)
    .join(" · ");
}

function BookingTitle({ b }: { b: BookingDTO }) {
  return (
    <span className="font-medium text-ink">
      {b.eventId && b.customerName ? b.customerName : b.responsibleName}
    </span>
  );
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
  ballRentalCents: number | null;
  sandSport: string | null;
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
  blockedClasses = [],
  closures = [],
  onOpenEvent,
  comandaSummaries,
  onOpenComanda,
  onOpenCustomer,
  canCreateBookings = false,
  canConfirmBookings = false,
  canManageBookings = false,
  canEditMensalistas = false,
  classGroups,
  dayUse = null,
  onOpenDayUse,
  today,
  nowMinute = 0,
  onGridChange,
}: {
  /** Avisa o painel quando a grade está aberta (ela usa mais largura) */
  onGridChange?: (grid: boolean) => void;
  /** Módulo Turmas: aulas de turma cobrada pela arena mostram os alunos e as mensalidades */
  classGroups?: ClassGroupDTO[];
  /** Módulo Day use: lista de participantes do dia para exibir e lançar direto pela Agenda */
  dayUse?: DayUseBoard | null;
  onOpenDayUse?: () => void;
  /** Data de hoje no fuso da arena */
  today?: string;
  /** Minuto do dia agora, no fuso da arena */
  nowMinute?: number;
  fields: FieldDTO[];
  bookings: BookingDTO[];
  venue: VenueDTO;
  slug: string;
  date: string;
  blockedMensalistas?: BlockedMensalista[];
  blockedClasses?: BlockedClass[];
  /** Fechamentos que valem neste dia */
  closures?: (ClosureRule & { reason: string | null })[];
  /** Com o módulo Eventos ligado: abre o evento na aba Eventos */
  onOpenEvent?: (eventId: string) => void;
  /** Com o módulo Comandas ligado: comandas do dia (chave = reserva ou `evento:<id>`) */
  comandaSummaries?: Record<string, ComandaSummary>;
  onOpenComanda?: (bookingId: string) => void;
  /** Com o módulo Clientes (só o dono): abre o perfil de quem reservou */
  onOpenCustomer?: (b: BookingDTO) => void;
  canCreateBookings?: boolean;
  canConfirmBookings?: boolean;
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
  const [blockedClassesOpen, setBlockedClassesOpen] = useState(false);
  // null até montar: no servidor não dá para saber o aparelho nem a última escolha.
  const [view, setView] = useState<AgendaView | null>(null);
  useEffect(() => {
    const saved = window.localStorage.getItem(AGENDA_VIEW_KEY);
    setView(
      saved === "grid" || saved === "list"
        ? saved
        : window.matchMedia("(min-width: 768px)").matches
          ? "grid"
          : "list",
    );
  }, []);
  function chooseView(next: AgendaView) {
    setView(next);
    window.localStorage.setItem(AGENDA_VIEW_KEY, next);
  }

  const activeFields = fields.filter((f) => f.active).sort((a, b) => a.sortOrder - b.sortOrder);
  const fieldCategories = [...new Set(activeFields.map((f) => f.category))];
  const confirmed = bookings.filter((b) => b.status === "confirmed");
  const venueBilledClassIds = new Set((classGroups ?? []).filter((c) => c.billing === "venue").map((c) => c.id));
  const payStateOf = (b: BookingDTO): BookingPayState =>
    bookingPayState(
      {
        date: b.date,
        startMinute: b.startMinute,
        paymentStatus: b.paymentStatus,
        notRealized: b.notRealized,
        chargedElsewhere:
          !!b.eventId || b.recurrence === "dayuse" || (!!b.classId && venueBilledClassIds.has(b.classId)),
      },
      { date: today ?? date, minute: nowMinute },
      venue.paymentTrackingSince,
    );
  // Só no dia de hoje: o que já terminou fica mais apagado que o que vem pela frente.
  const isPast = (b: BookingDTO) => today === date && b.endMinute <= nowMinute;
  const dayHours = hoursOnDate(venue.weekHours, date);
  const openM = (dayHours?.open ?? venue.openHour) * 60;
  const closeM = (dayHours?.close ?? venue.closeHour) * 60;
  const visibleFields =
    fieldFilter === "all"
      ? activeFields
      : fieldFilter.startsWith("modalidade:")
        ? activeFields.filter((f) => f.category === fieldFilter.slice("modalidade:".length))
        : fieldFilter.startsWith("campo:")
          ? activeFields.filter((f) => f.id === fieldFilter.slice("campo:".length))
          : activeFields.filter((f) => f.id === fieldFilter);

  function openMarcar(opts?: { fieldId?: string; startMinute?: number; endMinute?: number }) {
    if (!canCreateBookings) return;
    setPrefill(opts || {});
    setShowForm(true);
  }

  function closedBlocksFor(fieldId: string): ClosedBlock[] {
    return closures
      .filter((c) => closureAppliesTo(c, fieldId, date))
      .flatMap((c) => {
        const r = closureRange(c);
        const startMinute = Math.max(r.startMinute, openM);
        const endMinute = Math.min(r.endMinute, closeM);
        if (endMinute <= startMinute) return [];
        const wholeDay = startMinute === openM && endMinute === closeM;
        return [{ startMinute, endMinute, wholeDay, reason: c.reason }];
      });
  }

  function freeGapsFor(fieldId: string) {
    if (!dayHours) return [];
    const fieldBookings = confirmed.filter((b) => b.fieldId === fieldId);
    return computeFreeGaps(openM, closeM, [...fieldBookings, ...closedRangesFor(closures, fieldId, date)]);
  }

  /** Toque num horário vazio da grade: marca a partir dali, até 1h ou até o próximo ocupado. */
  function marcarAt(fieldId: string, minute: number) {
    const gap = freeGapsFor(fieldId).find((g) => minute >= g.startMinute && minute < g.endMinute);
    if (!gap || gap.endMinute - gap.startMinute < 15) return;
    const startMinute = Math.max(gap.startMinute, minute);
    openMarcar({ fieldId, startMinute, endMinute: Math.min(startMinute + 60, gap.endMinute) });
  }

  const fieldCategoryById = new Map(activeFields.map((f) => [f.id, f.category]));
  /** Modalidade no cartão, só na areia: turma usa a da turma; avulsa e mensalista, a escolhida ao marcar. */
  function sportOf(b: BookingDTO): string | null {
    if (fieldCategoryById.get(b.fieldId) !== "areia") return null;
    const group = b.classId ? classGroups?.find((c) => c.id === b.classId) : undefined;
    if (group) return CLASS_MODALITY_LABEL[normalizeClassModality(group.modality) ?? "outro"];
    return sandSportLabel(b.sandSport);
  }
  function dayUseEntryOf(b: BookingDTO) {
    if (b.recurrence !== "dayuse" || !b.dayUseSessionId || !dayUse) return undefined;
    return dayUse.today.find((t) => t.session.id === b.dayUseSessionId);
  }

  const showGrid = view === "grid" && activeFields.length > 1;
  useEffect(() => {
    onGridChange?.(showGrid);
  }, [showGrid, onGridChange]);
  useEffect(() => () => onGridChange?.(false), [onGridChange]);

  return (
    <div className="space-y-3 animate-fade-up sm:space-y-4" style={{ animationDelay: "60ms" }}>
      <div className="flex items-center justify-between gap-2">
        <h2 className="hidden font-display text-xl font-bold text-ink sm:block">Agenda</h2>
        <div className="flex w-full shrink-0 items-center gap-2 sm:ml-auto sm:w-auto">
          {activeFields.length > 1 && view && (
            <div className="inline-flex shrink-0 rounded-full border border-line bg-white p-0.5" role="group" aria-label="Visão da agenda">
              {(["list", "grid"] as const).map((v) => (
                <button
                  key={v}
                  type="button"
                  aria-pressed={view === v}
                  onClick={() => chooseView(v)}
                  className={`rounded-full px-3 py-1.5 text-xs font-semibold transition ${
                    view === v ? "bg-turf text-on-turf" : "text-muted hover:text-ink"
                  }`}
                >
                  {v === "list" ? "Lista" : "Grade"}
                </button>
              ))}
            </div>
          )}
          {!showGrid && (
            <Button
              type="button"
              variant="secondary"
              onClick={() => setBookedOnly((v) => !v)}
              aria-pressed={bookedOnly}
              className="flex-1 sm:flex-none"
            >
              {bookedOnly ? "Ver livres" : "Só marcados"}
            </Button>
          )}
          {canCreateBookings ? (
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

      {blockedClasses.length > 0 && (
        <div className="rounded-2xl border border-danger/25 bg-danger/5 px-3 py-2.5 sm:px-4 sm:py-3" role="status">
          <button
            type="button"
            onClick={() => setBlockedClassesOpen((v) => !v)}
            className="flex w-full items-center justify-between gap-2 text-left sm:pointer-events-none"
            aria-expanded={blockedClassesOpen}
          >
            <p className="text-sm font-semibold text-danger">
              {blockedClasses.length === 1
                ? "1 turma não entrou hoje"
                : `${blockedClasses.length} turmas não entraram hoje`}
            </p>
            <span className="text-xs font-semibold text-danger sm:hidden" aria-hidden>
              {blockedClassesOpen ? "−" : "+"}
            </span>
          </button>
          <ul className={`mt-2 space-y-1.5 ${blockedClassesOpen ? "block" : "hidden sm:block"}`}>
            {blockedClasses.map((b) => (
              <li key={b.classId} className="text-sm text-ink">
                <span className="font-medium">{b.className}</span>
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
        <div className="relative w-fit max-w-full">
          <select
            aria-label="Filtrar por espaço"
            value={fieldFilter}
            onChange={(e) => setFieldFilter(e.target.value)}
            className={`max-w-56 appearance-none truncate rounded-full border py-1.5 pl-3 text-sm font-semibold transition ${
              fieldFilter !== "all"
                ? "border-turf bg-lime-soft pr-9 text-turf-deep"
                : "border-line bg-white pr-7 text-ink hover:bg-lime-soft/60"
            }`}
          >
            <option value="all">Todos os espaços</option>
            {fieldCategories.length > 1
              ? fieldCategories.map((c) => (
                  <optgroup key={c} label={CATEGORY_SCOPE[c].group}>
                    <option value={`modalidade:${c}`}>{CATEGORY_SCOPE[c].all}</option>
                    {activeFields
                      .filter((f) => f.category === c)
                      .map((f) => (
                        <option key={f.id} value={`campo:${f.id}`}>
                          {f.name}
                        </option>
                      ))}
                  </optgroup>
                ))
              : activeFields.map((f) => (
                  <option key={f.id} value={`campo:${f.id}`}>
                    {f.name}
                  </option>
                ))}
          </select>
          {fieldFilter !== "all" ? (
            <button
              type="button"
              aria-label="Ver todos os espaços"
              title="Ver todos os espaços"
              onClick={() => setFieldFilter("all")}
              className="absolute right-1 top-1/2 flex h-7 w-7 -translate-y-1/2 items-center justify-center rounded-full text-xs text-turf-deep transition hover:bg-turf/10"
            >
              ✕
            </button>
          ) : (
            <span
              aria-hidden
              className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 text-xs text-muted"
            >
              ▾
            </span>
          )}
        </div>
      )}

      {!dayHours && (
        <p className="rounded-xl border border-line bg-sand/80 px-3 py-2.5 text-sm text-muted">
          A arena não abre neste dia, pelo horário de funcionamento (Ajustes › Horário de funcionamento).
        </p>
      )}

      {showGrid && (dayHours || confirmed.length > 0) && (
        <AgendaGrid
          fields={visibleFields}
          items={confirmed.filter((b) => visibleFields.some((f) => f.id === b.fieldId))}
          closed={visibleFields.flatMap((f) => closedBlocksFor(f.id).map((c) => ({ ...c, fieldId: f.id })))}
          openMinute={dayHours ? openM : closeM}
          closeMinute={closeM}
          nowMinute={today === date ? nowMinute : null}
          canCreate={canCreateBookings && !!dayHours}
          surface="sand"
          onItemClick={setSelected}
          onSlotClick={marcarAt}
          renderItem={(b, heightPx) => (
            <GridBookingCard
              b={b}
              state={payStateOf(b)}
              past={isPast(b)}
              heightPx={heightPx}
              sport={sportOf(b)}
              comanda={comandaSummaries?.[comandaKey(b)]}
              dayUseEntry={dayUseEntryOf(b)}
            />
          )}
        />
      )}

      <div className={showGrid ? "hidden" : "space-y-3 sm:space-y-4"}>
        {visibleFields.map((field) => {
          const fieldBookings = confirmed
            .filter((b) => b.fieldId === field.id)
            .sort((a, b) => a.startMinute - b.startMinute);
          const fieldClosed = closedBlocksFor(field.id);
          const gaps = freeGapsFor(field.id);

          return (
            <section
              key={field.id}
              className="overflow-hidden rounded-2xl border border-line bg-sand"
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
                {fieldBookings.length === 0 && fieldClosed.length === 0 ? (
                  !dayHours ? (
                    <p className="px-1 py-2 text-sm text-muted sm:py-3">Fechado neste dia.</p>
                  ) : bookedOnly ? (
                    <p className="px-1 py-2 text-sm text-muted sm:py-3">Livre o dia todo.</p>
                  ) : canCreateBookings ? (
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
                    <p className="rounded-xl border border-dashed border-line bg-white/50 px-3 py-3 text-sm text-muted sm:py-4">
                      Livre · {minuteToTime(openM)}–{minuteToTime(closeM)}
                    </p>
                  )
                ) : (
                  <Timeline
                    bookings={fieldBookings}
                    gaps={bookedOnly ? [] : gaps}
                    closed={fieldClosed}
                    comandaSummaries={comandaSummaries}
                    venueName={venue.name}
                    canCreate={canCreateBookings}
                    payStateOf={payStateOf}
                    isPast={isPast}
                    sportOf={sportOf}
                    dayUseEntryOf={dayUseEntryOf}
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

      {showForm && canCreateBookings && (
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
          canConfirmBookings={canConfirmBookings}
          canManageBookings={canManageBookings}
          canEditMensalistas={canEditMensalistas}
          onOpenEvent={onOpenEvent}
          comanda={selected && comandaSummaries ? comandaSummaries[comandaKey(selected)] : undefined}
          onOpenComanda={onOpenComanda}
          onOpenCustomer={onOpenCustomer}
          classGroup={selected.classId ? classGroups?.find((c) => c.id === selected.classId) : undefined}
          dayUseEntry={dayUseEntryOf(selected)}
          onOpenDayUse={onOpenDayUse}
          today={today}
          payState={payStateOf(selected)}
          chargeable={
            !selected.eventId &&
            selected.recurrence !== "dayuse" &&
            !(selected.classId && venueBilledClassIds.has(selected.classId))
          }
          canRegisterClassPayments={canCreateBookings}
          onClose={() => setSelected(null)}
        />
      )}
    </div>
  );
}

type ClosedBlock = { startMinute: number; endMinute: number; wholeDay: boolean; reason: string | null };
type DayUseTodayEntry = DayUseBoard["today"][number];

function dayUseSummaryLine(entry: DayUseTodayEntry | undefined, sport: string | null) {
  if (!entry) return sport ?? "";
  const count = entry.checkIns.length;
  const people = count === 0 ? "0 pessoas neste dia" : `${count} ${count === 1 ? "pessoa" : "pessoas"}`;
  const received = entry.totalCents > 0 ? formatBRL(entry.totalCents) : null;
  const pending = entry.pendingCents > 0 ? `${formatBRL(entry.pendingCents)} a receber` : null;
  return [people, received, pending, sport].filter(Boolean).join(" · ");
}

function Timeline({
  bookings,
  gaps,
  closed = [],
  comandaSummaries,
  venueName,
  canCreate = false,
  payStateOf,
  isPast,
  sportOf,
  dayUseEntryOf,
  onBookingClick,
  onGapClick,
}: {
  sportOf: (b: BookingDTO) => string | null;
  dayUseEntryOf?: (b: BookingDTO) => DayUseTodayEntry | undefined;
  isPast: (b: BookingDTO) => boolean;
  bookings: BookingDTO[];
  gaps: { startMinute: number; endMinute: number }[];
  closed?: ClosedBlock[];
  comandaSummaries?: Record<string, ComandaSummary>;
  venueName: string;
  canCreate?: boolean;
  payStateOf: (b: BookingDTO) => BookingPayState;
  onBookingClick: (b: BookingDTO) => void;
  onGapClick: (g: { startMinute: number; endMinute: number }) => void;
}) {
  type Item =
    | { kind: "booking"; start: number; booking: BookingDTO }
    | { kind: "gap"; start: number; gap: { startMinute: number; endMinute: number } }
    | { kind: "closed"; start: number; block: ClosedBlock };

  const items: Item[] = [
    ...bookings.map((b) => ({ kind: "booking" as const, start: b.startMinute, booking: b })),
    ...gaps
      .filter((g) => g.endMinute - g.startMinute >= 15)
      .map((g) => ({ kind: "gap" as const, start: g.startMinute, gap: g })),
    ...closed.map((c) => ({ kind: "closed" as const, start: c.startMinute, block: c })),
  ].sort((a, b) => a.start - b.start);

  return (
    <ul className="space-y-1.5 sm:space-y-2">
      {items.map((item) => {
        if (item.kind === "closed") {
          const { block } = item;
          return (
            <li
              key={`c-${block.startMinute}-${block.endMinute}`}
              className="flex items-center gap-2 rounded-xl border border-danger/20 bg-danger/5 px-3 py-2 text-xs"
            >
              <span className="font-semibold text-danger">Fechado</span>
              <span className="tabular-nums font-medium text-ink">
                {block.wholeDay
                  ? "o dia todo"
                  : `${minuteToTime(block.startMinute)}–${minuteToTime(block.endMinute)}`}
              </span>
              {block.reason && <span className="min-w-0 truncate text-muted">· {block.reason}</span>}
            </li>
          );
        }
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
              {canCreate ? (
                <button
                  type="button"
                  onClick={() => onGapClick(item.gap)}
                  className="w-full rounded-xl border border-dashed border-line bg-white/50 px-3 py-2 text-left text-xs text-muted hover:border-turf/40 hover:bg-lime-soft/40"
                >
                  {label}
                </button>
              ) : (
                <div className="w-full rounded-xl border border-dashed border-line bg-white/50 px-3 py-2 text-left text-xs text-muted">
                  {label}
                </div>
              )}
            </li>
          );
        }
        const b = item.booking;
        const waMessage = `Olá ${b.responsibleName}! Aqui é da Arena ${venueName} — sobre seu horário ${minuteToTime(b.startMinute)}–${minuteToTime(b.endMinute)}.`;
        const state = payStateOf(b);
        const payLabel = payStateLabel(b, state);
        const sport = sportOf(b);
        const dayUseEntry = dayUseEntryOf?.(b);
        const line = b.recurrence === "dayuse" ? dayUseSummaryLine(dayUseEntry, sport) : bookingPaymentLine(b, state, sport);
        const dayUseNames =
          b.recurrence === "dayuse" && dayUseEntry && dayUseEntry.checkIns.length > 0
            ? dayUseEntry.checkIns.map((c) => c.name).join(", ")
            : null;
        return (
          <li key={b.id} className="flex gap-1.5">
            <button
              type="button"
              onClick={() => onBookingClick(b)}
              className={`flex min-w-0 flex-1 items-center gap-3 rounded-xl border px-3 py-2.5 text-left transition hover:brightness-[0.98] sm:items-start sm:py-3 ${PAY_STATE_STYLE[state].card} ${
                isPast(b) ? "opacity-55" : ""
              }`}
            >
              <span className="shrink-0 font-sans text-sm font-bold tabular-nums text-turf">
                <span className="sm:hidden">
                  {minuteToTime(b.startMinute)}–{minuteToTime(b.endMinute)}
                  <span className="block text-[11px] font-semibold text-turf/70">
                    {bookingDuration(b.endMinute - b.startMinute)}
                  </span>
                </span>
                <span className="hidden w-[5.5rem] sm:block">
                  {minuteToTime(b.startMinute)}
                  <span className="block text-xs font-medium text-muted">
                    {minuteToTime(b.endMinute)}
                  </span>
                  <span className="block text-[11px] font-semibold text-turf/70">
                    {bookingDuration(b.endMinute - b.startMinute)}
                  </span>
                </span>
              </span>
              <span className="min-w-0 flex-1">
                <span className="flex flex-wrap items-center gap-1.5">
                  <BookingTitle b={b} />
                  {b.recurrence === "weekly" && <MensalistaTag />}
                  {b.recurrence === "class" && <TurmaTag />}
                  {b.recurrence === "dayuse" && <DayUseTag />}
                  {b.eventId && <EventTag />}
                  {comandaSummaries?.[comandaKey(b)] && <ComandaTag summary={comandaSummaries[comandaKey(b)]} />}
                  {b.awaitingConfirmation && <AwaitingConfirmationTag />}
                  {b.historyFlag && <HistoryFlagTag flag={b.historyFlag} />}
                </span>
                <span className="mt-1 flex min-w-0 items-center gap-1.5 text-xs tabular-nums text-ink">
                  {payLabel && (
                    <span
                      className={`inline-flex shrink-0 items-center gap-1 rounded-full px-2 py-0.5 text-[0.7rem] font-bold ${PAY_STATE_STYLE[state].pill}`}
                    >
                      <span aria-hidden>{PAY_STATE_STYLE[state].icon}</span>
                      {payLabel}
                    </span>
                  )}
                  <span className="min-w-0 truncate">{line}</span>
                </span>
                {dayUseNames ? (
                  <span className="mt-0.5 block truncate text-xs text-muted">{dayUseNames}</span>
                ) : (b.customerPhone || b.notes?.trim()) ? (
                  <span className="mt-0.5 hidden text-xs text-muted sm:block">
                    {b.customerPhone}
                    {b.notes?.trim() ? ` · ${b.notes}` : ""}
                  </span>
                ) : null}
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

type AgendaView = "list" | "grid";
const AGENDA_VIEW_KEY = "arenaops:agenda-view";

/** Marcação dentro da grade: mesmas cores e etiquetas da lista, encolhendo conforme a altura. */
function GridBookingCard({
  b,
  state,
  past,
  heightPx,
  sport,
  comanda,
  dayUseEntry,
}: {
  b: BookingDTO;
  state: BookingPayState;
  past: boolean;
  heightPx: number;
  /** Modalidade (só na areia) */
  sport: string | null;
  comanda?: ComandaSummary;
  dayUseEntry?: DayUseTodayEntry;
}) {
  const time = `${minuteToTime(b.startMinute)}–${minuteToTime(b.endMinute)}`;
  const payLabel = payStateLabel(b, state);
  const tag =
    b.recurrence === "class"
      ? "Turma"
      : b.recurrence === "dayuse"
        ? "Day use"
        : b.recurrence === "weekly"
          ? "Mensalista"
          : b.eventId
            ? "Evento"
            : null;
  const compact = heightPx < 44;
  const who = b.eventId && b.customerName ? b.customerName : b.responsibleName;
  const dayUseShort = dayUseEntry
    ? dayUseEntry.checkIns.length === 0
      ? "0 pessoas"
      : `${dayUseEntry.checkIns.length} ${dayUseEntry.checkIns.length === 1 ? "pessoa" : "pessoas"}${
          dayUseEntry.totalCents > 0 ? ` · ${formatBRL(dayUseEntry.totalCents)}` : ""
        }`
    : null;
  return (
    <span
      className={`flex h-full flex-col overflow-hidden rounded-lg border px-2 py-1 text-xs leading-tight transition hover:brightness-[0.98] ${PAY_STATE_STYLE[state].card} ${
        past ? "opacity-55" : ""
      }`}
      title={[time, who, dayUseShort, sport].filter(Boolean).join(" · ")}
    >
      {compact ? (
        <span className="truncate">
          <span className="font-bold tabular-nums text-turf">{minuteToTime(b.startMinute)}</span>{" "}
          <BookingTitle b={b} />
        </span>
      ) : (
        <>
          <span className="flex min-w-0 items-center gap-1">
            <span className="shrink-0 text-[11px] font-bold tabular-nums text-turf">
              {time}
              <span className="font-semibold text-turf/70"> · {bookingDuration(b.endMinute - b.startMinute)}</span>
            </span>
            {tag && (
              <span className="truncate rounded-full bg-lime px-1.5 text-[10px] font-bold text-turf-deep">{tag}</span>
            )}
            {comanda && <span className="shrink-0 text-[10px] font-bold text-muted">· comanda</span>}
          </span>
          <span className="mt-0.5 truncate text-[13px] font-semibold">
            <BookingTitle b={b} />
          </span>
          {heightPx >= 56 && (sport || payLabel || b.priceCents !== null || dayUseShort) && (
            <span className="mt-0.5 truncate text-[11px] font-semibold">
              {sport && <span className="text-turf">{sport}</span>}
              {(dayUseShort || payLabel || b.priceCents !== null) && (
                <span className={PAY_STATE_STYLE[state].text || "text-muted"}>
                  {sport ? " · " : ""}
                  {dayUseShort ?? [payLabel, b.priceCents !== null ? formatBRL(b.priceCents) : null].filter(Boolean).join(" · ")}
                </span>
              )}
            </span>
          )}
        </>
      )}
    </span>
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
  const [typed, setTyped] = useState<string | null>(() => {
    if (initialCents == null) return null;
    if (suggestedCents !== null && initialCents === suggestedCents) return null;
    return centsToInput(initialCents);
  });
  const prevSuggested = useMemo(() => ({ current: suggestedCents }), []);
  if (prevSuggested.current !== suggestedCents) {
    prevSuggested.current = suggestedCents;
    if (typed !== null && suggestedCents !== null) {
      setTyped(null);
    }
  }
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

/** Modalidade da areia e, se o dono oferece, a bola daquela modalidade (areia ou futebol). */
function CourtExtrasFields({
  category,
  balls,
  initialSport,
  initialWantsBall,
  onBallCents,
  onSport,
}: {
  category: FieldCategory;
  balls: VenueDTO["ballRental"];
  initialSport: string | null;
  initialWantsBall: boolean;
  onBallCents: (cents: number) => void;
  /** Modalidade escolhida (o preço da areia depende dela) */
  onSport?: (sport: string | null) => void;
}) {
  const [sport, setSport] = useState(initialSport ?? "");
  const [wantsBall, setWantsBall] = useState(initialWantsBall);
  if (category !== "areia" && category !== "futebol") return null;
  const offer = ballOfferFor(
    toVenueBallSettings(balls),
    category,
    category === "areia" ? normalizeSandSport(sport) : null,
  );
  if (category === "futebol" && !offer) return null;

  return (
    <>
      {category === "areia" && (
        <Select
          label="Modalidade"
          name="sandSport"
          value={sport}
          required
          onChange={(e) => {
            setSport(e.target.value);
            setWantsBall(false);
            onBallCents(0);
            onSport?.(e.target.value || null);
          }}
        >
          <option value="">Selecione</option>
          {SAND_SPORTS.map((option) => (
            <option key={option} value={option}>
              {SAND_SPORT_LABEL[option]}
            </option>
          ))}
        </Select>
      )}
      {offer && (
        <label className="flex cursor-pointer items-start gap-2.5 rounded-xl border border-line bg-white/80 px-3 py-2.5">
          <input
            type="checkbox"
            name="ballRental"
            checked={wantsBall}
            onChange={(e) => {
              setWantsBall(e.target.checked);
              onBallCents(e.target.checked ? offer.cents : 0);
            }}
            className="mt-0.5 h-4 w-4 accent-turf"
          />
          <span>
            <span className="block text-sm font-semibold text-ink">
              Alugar {offer.label.toLowerCase()} (+ {formatBRL(offer.cents)})
            </span>
            <span className="block text-xs text-muted">
              Enquanto o valor não for digitado, a sugestão já inclui a bola.
            </span>
          </span>
        </label>
      )}
    </>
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
  // Marcar novo: só o horário do dia. Editar: o horário geral, porque a reserva pode estar fora de um horário novo.
  const dayHours = (!editing && hoursOnDate(venue.weekHours, date)) || {
    open: venue.openHour,
    close: venue.closeHour,
  };
  const times = useMemo(
    () => generateTimeOptions(dayHours.open, dayHours.close, 15),
    [dayHours.open, dayHours.close],
  );

  const defaultStartStr = minuteToTime(
    booking?.startMinute ?? defaultStart ?? dayHours.open * 60,
  );
  const defaultEndStr = minuteToTime(
    booking?.endMinute ??
      defaultEnd ??
      Math.min((defaultStart ?? dayHours.open * 60) + 60, dayHours.close * 60),
  );
  const [fieldId, setFieldId] = useState(booking?.fieldId ?? defaultFieldId ?? fields[0]?.id);
  const [startStr, setStartStr] = useState(defaultStartStr);
  const [endStr, setEndStr] = useState(defaultEndStr);
  const [ballExtra, setBallExtra] = useState(booking?.ballRentalCents ?? 0);
  const [sport, setSport] = useState<string | null>(booking?.sandSport ?? null);
  const [mensalista, setMensalista] = useState(false);
  const selectedField = fields.find((f) => f.id === fieldId);
  const fieldPrice = selectedField
    ? bookingPrice(selectedField, venue.pricing, {
        date,
        startMinute: timeStrToMinute(startStr),
        endMinute: timeStrToMinute(endStr),
        sandSport: sport,
        mensalista: mensalista || isWeekly,
      })
    : null;
  const suggestedPrice = fieldPrice === null ? null : fieldPrice + ballExtra;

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
          onChange={(e) => {
            setFieldId(e.target.value);
            setBallExtra(0);
            setSport(null);
          }}
          required
        >
          {fields.map((f) => (
            <option key={f.id} value={f.id}>
              {f.name}
            </option>
          ))}
        </Select>

        {selectedField && (
          <CourtExtrasFields
            key={fieldId}
            category={selectedField.category}
            balls={venue.ballRental}
            initialSport={booking && booking.fieldId === fieldId ? booking.sandSport : null}
            initialWantsBall={Boolean(booking && booking.fieldId === fieldId && booking.ballRentalCents !== null)}
            onBallCents={setBallExtra}
            onSport={setSport}
          />
        )}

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

        <CustomerFields
          slug={slug}
          nameLabel="Responsável"
          nameRequired
          namePlaceholder="Nome de quem reservou"
          defaultName={booking?.responsibleName}
          phoneRequired
          defaultPhone={booking?.customerPhone}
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
              checked={mensalista}
              onChange={(e) => setMensalista(e.target.checked)}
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
  canConfirmBookings = false,
  canManageBookings = false,
  canEditMensalistas = false,
  onOpenEvent,
  comanda,
  onOpenComanda,
  onOpenCustomer,
  classGroup,
  dayUseEntry,
  onOpenDayUse,
  today,
  payState = "none",
  chargeable = true,
  canRegisterClassPayments = false,
  onClose,
}: {
  /** Situação de pagamento desta marcação na Agenda */
  payState?: BookingPayState;
  /** Falso para evento e aula de turma cobrada pela arena (pagamento é em outro lugar) */
  chargeable?: boolean;
  booking: BookingDTO;
  slug: string;
  fields: FieldDTO[];
  venue: VenueDTO;
  canConfirmBookings?: boolean;
  canManageBookings?: boolean;
  canEditMensalistas?: boolean;
  onOpenEvent?: (eventId: string) => void;
  /** Comanda já aberta para esta reserva (ou para o evento dela) */
  comanda?: ComandaSummary;
  onOpenComanda?: (bookingId: string) => void;
  onOpenCustomer?: (b: BookingDTO) => void;
  /** Turma desta aula (se for de turma) */
  classGroup?: ClassGroupDTO;
  /** Dados do day use desta data (se for day use) */
  dayUseEntry?: DayUseTodayEntry;
  onOpenDayUse?: () => void;
  today?: string;
  canRegisterClassPayments?: boolean;
  onClose: () => void;
}) {
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const [editing, setEditing] = useState(false);
  const [confirmMode, setConfirmMode] = useState<"this" | "future" | null>(null);
  const [cancelledBy, setCancelledBy] = useState<"customer" | "arena" | null>(null);
  const isWeekly = booking.recurrence === "weekly" && !!booking.seriesId;
  // Avulsa e reserva do link: quem cancelou decide se entra no aviso "última vez" do cliente.
  const asksWhoCancelled = booking.recurrence === "none" && !booking.eventId;
  const fieldName =
    booking.fieldName || fields.find((f) => f.id === booking.fieldId)?.name || "Campo";
  // Aula de turma não grava modalidade na marcação: vale a da turma (atual, mesmo se editada depois).
  const sportLabel = classGroup
    ? CLASS_MODALITY_LABEL[normalizeClassModality(classGroup.modality) ?? "outro"]
    : sandSportLabel(booking.sandSport);

  function runCancel(mode: "this" | "future") {
    if (asksWhoCancelled && !cancelledBy) {
      setError("Escolha quem cancelou");
      return;
    }
    setError(null);
    startTransition(async () => {
      const result = await cancelBookingAction(slug, booking.id, mode, asksWhoCancelled ? cancelledBy : undefined);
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
  const [receiving, setReceiving] = useState(false);
  const [receivedMethod, setReceivedMethod] = useState<string>(
    RECEIVED_METHOD_OPTIONS.some((m) => m.value === booking.paymentMethod) ? booking.paymentMethod : "pix",
  );

  function runMarkPaid() {
    setError(null);
    startTransition(async () => {
      const result = await markBookingPaidAction(slug, booking.id, receivedMethod);
      if (!result.ok) {
        setError(result.error);
        return;
      }
      onClose();
    });
  }

  function runUnmarkPaid() {
    setError(null);
    startTransition(async () => {
      const result = await unmarkBookingPaidAction(slug, booking.id);
      if (!result.ok) {
        setError(result.error);
        return;
      }
      onClose();
    });
  }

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

          {asksWhoCancelled && !endingSeries && (
            <fieldset className="space-y-1.5">
              <legend className="mb-1 text-sm font-semibold text-ink">Quem cancelou?</legend>
              {(
                [
                  { value: "customer", label: "O cliente desistiu", hint: "Aparece como aviso na próxima reserva dele" },
                  { value: "arena", label: "A arena cancelou", hint: "Chuva, manutenção, horário recusado…" },
                ] as const
              ).map((o) => (
                <label
                  key={o.value}
                  className={`flex cursor-pointer items-start gap-2.5 rounded-xl border px-3 py-2.5 transition ${
                    cancelledBy === o.value ? "border-turf/50 bg-lime-soft/50" : "border-line bg-white hover:border-turf/30"
                  }`}
                >
                  <input
                    type="radio"
                    name="cancelledBy"
                    value={o.value}
                    checked={cancelledBy === o.value}
                    onChange={() => {
                      setCancelledBy(o.value);
                      setError(null);
                    }}
                    className="mt-0.5 accent-turf"
                  />
                  <span>
                    <span className="block text-sm font-semibold text-ink">{o.label}</span>
                    <span className="block text-xs text-muted">{o.hint}</span>
                  </span>
                </label>
              ))}
            </fieldset>
          )}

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
              disabled={pending || (asksWhoCancelled && !endingSeries && !cancelledBy)}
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
            {booking.recurrence === "class" && <TurmaTag />}
            {booking.recurrence === "dayuse" && <DayUseTag />}
            {booking.eventId && <EventTag />}
            {booking.source === "public" && <PublicLinkTag />}
            {sportLabel && <Badge tone="lime">{sportLabel}</Badge>}
            {booking.ballRentalCents !== null && <BallRentalTag />}
            {booking.awaitingConfirmation && <AwaitingConfirmationTag />}
            {booking.notRealized && <NotRealizedTag />}
            {!chargeable && booking.recurrence !== "dayuse" && (
              <PaymentTag method={booking.paymentMethod} paymentStatus={booking.paymentStatus} />
            )}
          </div>
          <p className="mt-1.5 font-sans text-sm font-semibold tabular-nums text-turf">
            {minuteToTime(booking.startMinute)} – {minuteToTime(booking.endMinute)}
          </p>
          <dl className="mt-2.5 space-y-1 text-sm">
            <div className="flex justify-between gap-3">
              <dt className="text-muted">Campo</dt>
              <dd className="font-medium text-ink">{fieldName}</dd>
            </div>
            {booking.eventId && (
              <div className="flex justify-between gap-3">
                <dt className="text-muted">Responsável</dt>
                <dd className="font-medium text-ink">{booking.responsibleName}</dd>
              </div>
            )}
            {booking.recurrence !== "dayuse" && (
              <div className="flex justify-between gap-3">
                <dt className="text-muted">Telefone</dt>
                <dd className="font-medium text-ink">{booking.customerPhone}</dd>
              </div>
            )}
            {booking.recurrence !== "dayuse" && (
              <div className="flex justify-between gap-3">
                <dt className="text-muted">Pagamento</dt>
                <dd className="font-medium text-ink">{paymentMethodLabel(booking.paymentMethod)}</dd>
              </div>
            )}
            {booking.priceCents !== null && (
              <div className="flex justify-between gap-3">
                <dt className="text-muted">Valor</dt>
                <dd className="font-medium tabular-nums text-ink">{formatBRL(booking.priceCents)}</dd>
              </div>
            )}
            {(sportLabel || fields.find((f) => f.id === booking.fieldId)?.category === "areia") && (
              <div className="flex justify-between gap-3">
                <dt className="text-muted">Modalidade</dt>
                <dd className="font-medium text-ink">{sportLabel ?? "Não informada"}</dd>
              </div>
            )}
            {booking.ballRentalCents !== null && (
              <div className="flex justify-between gap-3">
                <dt className="text-muted">Bola alugada</dt>
                <dd className="font-medium tabular-nums text-ink">
                  {formatBRL(booking.ballRentalCents)}
                  {booking.priceCents !== null && (
                    <span className="font-normal text-muted"> (já no valor)</span>
                  )}
                </dd>
              </div>
            )}
            {booking.recurrence !== "dayuse" && (
              <div className="pt-0.5">
                <dt className="text-muted">Observações</dt>
                <dd className="mt-0.5 text-ink">
                  {booking.notes?.trim() ? booking.notes : "Sem observações"}
                </dd>
              </div>
            )}
          </dl>
          {booking.createdByName && (
            <p className="mt-2.5 border-t border-line pt-2 text-xs text-muted">
              {booking.recurrence === "weekly" ? "Mensalista cadastrado por" : "Marcado por"}{" "}
              {booking.createdByName}
            </p>
          )}
        </div>

        {booking.historyFlag && (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-300 bg-amber-50 px-3 py-2.5 text-sm text-amber-950">
            <p>
              <span className="font-semibold">Da última vez</span> ({formatCompactDateLabel(booking.historyFlag.date)}),{" "}
              {booking.historyFlag.kind === "cancelled"
                ? "esta pessoa cancelou a reserva."
                : "esta pessoa não pagou ou não veio."}
            </p>
            {onOpenCustomer && (
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onOpenCustomer(booking);
                }}
                className="shrink-0 rounded-lg px-2 py-1 text-sm font-semibold text-amber-950 underline underline-offset-2 hover:bg-amber-100"
              >
                Ver cliente
              </button>
            )}
          </div>
        )}

        {error && (
          <p className="rounded-xl bg-danger/10 px-3 py-2 text-sm text-danger">{error}</p>
        )}

        {chargeable && booking.status === "confirmed" && (
          <div
            className={`space-y-2 rounded-xl border p-3 ${
              payState === "paid"
                ? "border-turf/30 bg-lime-soft/50"
                : payState === "missed"
                  ? "border-danger/30 bg-danger/5"
                  : payState === "none"
                    ? "border-line bg-white/80"
                    : "border-amber-300 bg-amber-50"
            }`}
          >
            {payState === "paid" ? (
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-sm font-semibold text-turf">
                  {payStateLabel(booking, "paid")}
                  {booking.paidByName && (
                    <span className="font-normal text-muted"> · por {booking.paidByName}</span>
                  )}
                </p>
                {canManageBookings && booking.paidByName && (
                  <button
                    type="button"
                    className="text-xs font-semibold text-muted underline"
                    disabled={pending}
                    onClick={runUnmarkPaid}
                  >
                    Desfazer pagamento
                  </button>
                )}
              </div>
            ) : (
              <>
                {payState !== "none" && (
                  <p className={`text-sm font-semibold ${PAY_STATE_STYLE[payState].text}`}>
                    {PAY_STATE_LABEL[payState]}
                    {payState === "missed" ? " — desfaça abaixo se a pessoa acertar depois" : ""}
                  </p>
                )}
                {canConfirmBookings && payState !== "missed" &&
                  (receiving ? (
                    <div className="flex items-end gap-2">
                      <Select
                        label="Recebeu em"
                        value={receivedMethod}
                        onChange={(e) => setReceivedMethod(e.target.value)}
                        className="flex-1"
                      >
                        {RECEIVED_METHOD_OPTIONS.map((m) => (
                          <option key={m.value} value={m.value}>
                            {m.label}
                          </option>
                        ))}
                      </Select>
                      <Button type="button" disabled={pending} onClick={runMarkPaid}>
                        {pending ? "Salvando…" : "Confirmar"}
                      </Button>
                    </div>
                  ) : (
                    <Button type="button" variant="primary" className="w-full" disabled={pending} onClick={() => setReceiving(true)}>
                      Recebi o pagamento
                    </Button>
                  ))}
              </>
            )}
          </div>
        )}

        {classGroup?.billing === "venue" && today && (
          <div className="space-y-2 rounded-xl border border-line bg-white/80 p-3">
            <p className="text-sm font-semibold text-ink">Alunos da turma</p>
            <ClassStudents
              slug={slug}
              className={classGroup.name}
              venueName={venue.name}
              students={classGroup.students}
              today={today}
              graceDays={venue.classGraceDays}
              canRegister={canRegisterClassPayments}
              canEdit={false}
              actions={classStudentActions(slug, classGroup.id)}
            />
          </div>
        )}

        <WhatsAppLink
          phone={booking.customerPhone}
          label={booking.responsibleName}
          message={`Olá ${booking.responsibleName}! Aqui é da Arena ${venue.name} — sobre seu horário ${minuteToTime(booking.startMinute)}–${minuteToTime(booking.endMinute)}.`}
          className="flex w-full items-center justify-center gap-2 rounded-xl bg-lime px-4 py-2.5 text-sm font-bold text-turf-deep transition hover:brightness-95"
        />

        {onOpenComanda && booking.recurrence !== "dayuse" && (comanda || booking.status === "confirmed") && (
          <Button
            type="button"
            variant="secondary"
            className="w-full"
            onClick={() => {
              onClose();
              onOpenComanda(booking.id);
            }}
          >
            {comanda
              ? `Ver comanda · ${formatBRL(comanda.totalCents)}${comanda.status === "closed" ? " (fechada)" : ""}`
              : "Abrir comanda"}
          </Button>
        )}

        {booking.recurrence === "dayuse" ? (
          <div className="space-y-3">
            {dayUseEntry ? (
              <DayUseSessionCheckIns
                slug={slug}
                date={booking.date}
                session={dayUseEntry.session}
                checkIns={dayUseEntry.checkIns}
                totalCents={dayUseEntry.totalCents}
                pendingCents={dayUseEntry.pendingCents}
                canCheckIn={canRegisterClassPayments}
                showHeader={false}
              />
            ) : (
              <p className="rounded-xl bg-lime-soft/60 px-3 py-2 text-sm text-ink">
                Este horário está separado para day use.
              </p>
            )}
            {onOpenDayUse && (
              <Button
                type="button"
                variant="secondary"
                className="w-full"
                onClick={() => {
                  onClose();
                  onOpenDayUse();
                }}
              >
                Abrir aba Day use
              </Button>
            )}
          </div>
        ) : booking.eventId ? (
          onOpenEvent && (
            <Button
              type="button"
              variant="primary"
              className="w-full"
              onClick={() => {
                onClose();
                onOpenEvent(booking.eventId!);
              }}
            >
              Abrir evento
            </Button>
          )
        ) : canConfirmBookings || canManageBookings ? (
          <>
            {canConfirmBookings && booking.awaitingConfirmation && (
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

            {canManageBookings && (
              <Button
                type="button"
                variant={booking.awaitingConfirmation ? "secondary" : "primary"}
                className="w-full"
                disabled={pending}
                onClick={() => setEditing(true)}
              >
                Editar marcação
              </Button>
            )}

            {canConfirmBookings && (booking.notRealized || gameEnded) && (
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

            {canManageBookings && (
              <Button
                type="button"
                variant="secondary"
                className="w-full"
                disabled={pending}
                onClick={() => setConfirmMode("this")}
              >
                {isWeekly ? "Cancelar só esta semana…" : "Cancelar marcação…"}
              </Button>
            )}

            {canManageBookings && isWeekly && canEditMensalistas && (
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

export function Sheet({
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
    <div className="fixed inset-0 z-[100] flex items-end justify-center sm:items-center sm:p-4">
      <button
        type="button"
        className="absolute inset-0 bg-ink/40 animate-fade-in"
        aria-label="Fechar"
        onClick={onClose}
      />
      <div className="relative z-10 max-h-[90dvh] w-full max-w-md overflow-y-auto rounded-t-2xl border border-line bg-sand p-4 shadow-xl animate-sheet-up sm:rounded-2xl sm:animate-fade-up">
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
  balls,
  pricing,
  times,
  initial,
}: {
  fields: FieldDTO[];
  balls: VenueDTO["ballRental"];
  pricing: VenuePricing;
  times: string[];
  initial: {
    fieldId?: string;
    weekday: string;
    start: string;
    end: string;
    paymentMethod: string;
    priceCents: number | null;
    sandSport: string | null;
    wantsBall: boolean;
  };
}) {
  const [fieldId, setFieldId] = useState(initial.fieldId);
  const [startStr, setStartStr] = useState(initial.start);
  const [endStr, setEndStr] = useState(initial.end);
  const selectedField = fields.find((f) => f.id === fieldId);
  const [ballExtra, setBallExtra] = useState(() => {
    if (!initial.wantsBall) return 0;
    const cat = fields.find((f) => f.id === initial.fieldId)?.category ?? "areia";
    return (
      ballOfferFor(
        toVenueBallSettings(balls),
        cat,
        cat === "areia" ? normalizeSandSport(initial.sandSport) : null,
      )?.cents ?? 0
    );
  });
  const [sport, setSport] = useState<string | null>(initial.sandSport);
  const [weekday, setWeekday] = useState(Number(initial.weekday));
  // Valor por jogo do mensalista: faixa do início, dia da semana (sábado/domingo = fim de semana).
  const fieldPrice = selectedField
    ? bookingPrice(selectedField, pricing, {
        weekday,
        startMinute: timeStrToMinute(startStr),
        endMinute: timeStrToMinute(endStr),
        sandSport: sport,
        mensalista: true,
      })
    : null;
  const suggestedPrice = fieldPrice === null ? null : fieldPrice + ballExtra;

  return (
    <>
      <Select
        label="Campo"
        name="fieldId"
        defaultValue={initial.fieldId}
        onChange={(e) => {
          setFieldId(e.target.value);
          setBallExtra(0);
          setSport(null);
        }}
        required
      >
        {fields.map((f) => (
          <option key={f.id} value={f.id}>
            {f.name}
          </option>
        ))}
      </Select>
      {selectedField && (
        <CourtExtrasFields
          key={fieldId}
          category={selectedField.category}
          balls={balls}
          initialSport={fieldId === initial.fieldId ? initial.sandSport : null}
          initialWantsBall={fieldId === initial.fieldId && initial.wantsBall}
          onBallCents={setBallExtra}
          onSport={setSport}
        />
      )}
      <Select
        label="Dia da semana"
        name="weekday"
        defaultValue={initial.weekday}
        onChange={(e) => setWeekday(Number(e.target.value))}
        required
      >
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
                {sandSportLabel(s.sandSport) ? ` · ${sandSportLabel(s.sandSport)}` : ""}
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
            <CustomerFields slug={slug} nameLabel="Responsável" nameRequired phoneRequired autoFocus />
            <SeriesScheduleFields
              fields={activeFields}
              balls={venue.ballRental}
              pricing={venue.pricing}
              times={times}
              initial={{
                fieldId: activeFields[0]?.id,
                weekday: defaultWeekday,
                start: defaultStart,
                end: defaultEnd,
                paymentMethod: "unpaid",
                priceCents: null,
                sandSport: null,
                wantsBall: false,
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
            <CustomerFields
              slug={slug}
              nameLabel="Responsável"
              nameRequired
              defaultName={editing.responsibleName}
              phoneRequired
              defaultPhone={editing.customerPhone}
            />
            <SeriesScheduleFields
              fields={activeFields}
              balls={venue.ballRental}
              pricing={venue.pricing}
              times={times}
              initial={{
                fieldId: editing.fieldId,
                weekday: String(editing.weekday),
                start: minuteToTime(editing.startMinute),
                end: minuteToTime(editing.endMinute),
                paymentMethod: editing.paymentMethod || "unpaid",
                priceCents: editing.priceCents,
                sandSport: editing.sandSport,
                wantsBall: editing.ballRentalCents !== null,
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
