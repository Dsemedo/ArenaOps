"use client";

import { useEffect, useRef, useState, useTransition, type FormEvent } from "react";
import { createPortal } from "react-dom";
import { useRouter } from "next/navigation";
import { Button, Input, Textarea } from "./ui";
import { PhoneInput } from "./phone-input";
import { DatePickerPopover } from "./date-nav";
import { PixPayment } from "./pix-payment";
import { WhatsAppIcon } from "./whatsapp-icon";
import { addDaysISO, formatDateLabel, minuteToTime } from "@/lib/time";
import { whatsappHref } from "@/lib/whatsapp";
import {
  createPublicBookingAction,
  getPublicBookingStatusesAction,
  recreatePublicCheckoutAction,
  type PublicBookingResult,
  type PublicBookingStatus,
} from "@/lib/public-actions";
import type { PublicFieldSlots } from "@/lib/public-booking";
import {
  FIELD_CATEGORIES,
  FIELD_CATEGORY_LABEL,
  hasFlexibleDuration,
  type FieldCategory,
} from "@/lib/field-category";
import {
  SAND_SPORTS,
  SAND_SPORT_LABEL,
  sandSportLabel,
  type BallOffer,
  type SandSport,
} from "@/lib/ball-rental";
import { formatBRL } from "@/lib/money";
import {
  SIMPLE_PRICING,
  bookingPrice,
  usesPriceTable,
  type PriceTable,
  type VenuePricing,
} from "@/lib/pricing";
import { shiftNoticeSummary, type ShiftNotice } from "@/lib/notice-shifts";
import {
  loadSavedBookings,
  saveBooking,
  type SavedBooking,
} from "@/lib/saved-bookings";

type BallOffers = {
  futebol: BallOffer | null;
  volei: BallOffer | null;
  futevolei: BallOffer | null;
};

type SelectedSlot = {
  fieldId: string;
  fieldName: string;
  category: FieldCategory;
  startMinute: number;
  endMinute: number;
  hourlyPriceCents: number | null;
  priceTable: PriceTable | null;
  balls: BallOffers;
};

type SlotPricing = { category: FieldCategory; hourlyPriceCents: number | null; priceTable: PriceTable | null };

/** Valor do horário; quadra de areia depende do esporte (sem esporte, null). */
function slotPrice(
  field: SlotPricing,
  pricing: VenuePricing,
  date: string,
  startMinute: number,
  endMinute: number,
  sport: string | null,
): number | null {
  return bookingPrice(field, pricing, { date, startMinute, endMinute, sandSport: sport });
}

/** Menor e maior valor entre os horários (e, na areia com tabela, entre os esportes); null = tudo a combinar. */
function priceRange(
  field: SlotPricing,
  pricing: VenuePricing,
  date: string,
  starts: number[],
  duration: number,
): { min: number; max: number } | null {
  const sports: (string | null)[] =
    field.category === "areia" && usesPriceTable(pricing, field.category) ? [...SAND_SPORTS] : [null];
  const values = starts.flatMap((s) =>
    sports.map((sport) => slotPrice(field, pricing, date, s, s + duration, sport)),
  );
  const known = values.filter((v): v is number => v !== null);
  if (known.length === 0) return null;
  return { min: Math.min(...known), max: Math.max(...known) };
}

function rentalText(field: { category: FieldCategory; balls: BallOffers }): string | null {
  if (field.category === "evento") return null;
  if (field.category !== "areia") {
    return field.balls.futebol ? `Aluguel de bola: ${formatBRL(field.balls.futebol.cents)}` : null;
  }
  const offers: [string, BallOffer | null][] = [
    ["vôlei", field.balls.volei],
    ["futevôlei", field.balls.futevolei],
  ];
  const parts = offers.flatMap(([sport, offer]) => (offer ? [`${sport} ${formatBRL(offer.cents)}`] : []));
  return parts.length > 0 ? `Aluguel de bola: ${parts.join(" · ")}` : null;
}

function formatDuration(minutes: number): string {
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  if (h === 0) return `${m} min`;
  return m === 0 ? `${h}h` : `${h}h${String(m).padStart(2, "0")}`;
}

type Confirmed = Extract<PublicBookingResult, { ok: true }>["booking"];
type ConfirmedPix = Extract<PublicBookingResult, { ok: true }>["pix"];

function bookingSummary(b: Confirmed): string {
  const range = `${minuteToTime(b.startMinute)}–${minuteToTime(b.endMinute)}`;
  const price = b.priceCents !== null ? ` (${formatBRL(b.priceCents)})` : "";
  const sport = sandSportLabel(b.sandSport);
  const ball = b.ballRentalCents ? ", com aluguel de bola" : "";
  return `${b.fieldName}${sport ? ` (${sport})` : ""}, ${formatDateLabel(b.date)}, ${range}${price}${ball}`;
}

function statusStyle(info: PublicBookingStatus): { label: string; className: string } {
  if (info.status === "confirmed") {
    return { label: "Confirmada", className: "bg-turf text-on-turf" };
  }
  if (info.status === "cancelled") {
    return { label: "Cancelada pela arena", className: "bg-danger/10 text-danger" };
  }
  if (info.status === "missing") {
    return { label: "Não encontrada — fale com a arena", className: "bg-line text-muted" };
  }
  if (info.paymentStatus === "awaiting_payment") {
    return { label: "Aguardando pagamento", className: "bg-amber-100 text-amber-900" };
  }
  if (info.paymentStatus === "failed") {
    return { label: "Pagamento não concluído", className: "bg-danger/10 text-danger" };
  }
  return { label: "Aguardando confirmação da arena", className: "bg-amber-100 text-amber-900" };
}

function BookingStatusPill({ info }: { info: PublicBookingStatus }) {
  const style = statusStyle(info);
  return (
    <span
      className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-semibold ${style.className}`}
    >
      {style.label}
    </span>
  );
}

function SavedBookingsList({
  bookings,
  statuses,
  venuePhone,
  slug,
  onShowPix,
}: {
  bookings: SavedBooking[];
  statuses: Record<string, PublicBookingStatus>;
  venuePhone: string | null;
  slug: string;
  onShowPix: (booking: SavedBooking) => void;
}) {
  return (
    <section aria-labelledby="saved-bookings-title" className="space-y-2 animate-fade-up">
      <h2 id="saved-bookings-title" className="font-display text-lg font-bold text-ink">
        {bookings.length === 1 ? "Sua reserva" : "Suas reservas"}
      </h2>
      <ul className="space-y-2">
        {bookings.map((saved) => {
          const info = saved.token ? statuses[saved.token] : undefined;
          // A arena pode ter mudado campo ou horário; o servidor manda o atual.
          const b: SavedBooking =
            info?.fieldName && info.date && info.startMinute !== undefined && info.endMinute !== undefined
              ? {
                  ...saved,
                  fieldName: info.fieldName,
                  date: info.date,
                  startMinute: info.startMinute,
                  endMinute: info.endMinute,
                }
              : saved;
          const inactive = info?.status === "cancelled" || info?.status === "missing";
          const waHref = venuePhone
            ? whatsappHref(venuePhone, `Olá! Sobre minha reserva pelo link: ${bookingSummary(b)}.`)
            : null;
          const showPix = !!b.pix && !inactive;
          const needsMpPay =
            !inactive &&
            b.awaitsMp &&
            b.token &&
            info &&
            info.status === "pending" &&
            (info.paymentStatus === "awaiting_payment" || info.paymentStatus === "failed");
          return (
            <li
              key={b.savedAt}
              className={`rounded-2xl border p-3 ${inactive ? "border-line bg-white/70" : "border-turf/30 bg-lime-soft/50"}`}
            >
              {info && (
                <div className="mb-2">
                  <BookingStatusPill info={info} />
                </div>
              )}
              <div className={inactive ? "opacity-60" : ""}>
                <p className="font-display text-base font-bold text-turf-deep">{b.fieldName}</p>
                <p className="text-sm font-semibold text-ink">{formatDateLabel(b.date)}</p>
                <p className="font-sans text-sm font-semibold tabular-nums text-turf">
                  {minuteToTime(b.startMinute)}–{minuteToTime(b.endMinute)}
                </p>
                {b.priceCents !== null && (
                  <p className="text-sm tabular-nums text-ink">
                    {formatBRL(b.priceCents)}
                    {sandSportLabel(b.sandSport) ? ` · ${sandSportLabel(b.sandSport)}` : ""}
                    {b.ballRentalCents ? " · com bola" : ""}
                  </p>
                )}
                {b.priceCents === null && b.ballRentalCents && (
                  <p className="text-sm text-ink">Com aluguel de bola</p>
                )}
              </div>
              {(showPix || waHref || needsMpPay) && (
                <div className="mt-2.5 flex flex-wrap gap-2">
                  {needsMpPay && b.token && <ResumeMpPayButton slug={slug} statusToken={b.token} />}
                  {showPix && (
                    <button
                      type="button"
                      onClick={() => onShowPix(b)}
                      className="rounded-xl bg-turf px-3 py-2 text-sm font-bold text-on-turf transition hover:brightness-110"
                    >
                      Ver Pix
                    </button>
                  )}
                  {waHref && (
                    <a
                      href={waHref}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1.5 rounded-xl bg-lime px-3 py-2 text-sm font-bold text-turf-deep transition hover:brightness-95"
                    >
                      <WhatsAppIcon className="h-4 w-4" />
                      Falar com a arena
                    </a>
                  )}
                </div>
              )}
            </li>
          );
        })}
      </ul>
    </section>
  );
}

function ResumeMpPayButton({ slug, statusToken }: { slug: string; statusToken: string }) {
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  return (
    <div className="w-full space-y-1 sm:w-auto">
      <button
        type="button"
        disabled={pending}
        onClick={() => {
          setError(null);
          startTransition(async () => {
            const result = await recreatePublicCheckoutAction(slug, statusToken);
            if (!result.ok) {
              setError(result.error);
              return;
            }
            window.location.assign(result.checkoutUrl);
          });
        }}
        className="rounded-xl bg-turf px-3 py-2 text-sm font-bold text-on-turf transition hover:brightness-110 disabled:opacity-60"
      >
        {pending ? "Abrindo…" : "Pagar no Mercado Pago"}
      </button>
      {error && <p className="text-xs text-danger">{error}</p>}
    </div>
  );
}

function SavedPixSheet({
  booking,
  venuePhone,
  onClose,
}: {
  booking: SavedBooking;
  venuePhone: string | null;
  onClose: () => void;
}) {
  if (!booking.pix) return null;
  const waHref = venuePhone
    ? whatsappHref(
        venuePhone,
        `Olá! Reservei pelo link: ${bookingSummary(booking)}. Segue o comprovante do Pix.`,
      )
    : null;
  return (
    <Sheet title="Sua reserva" onClose={onClose}>
      <div className="space-y-3">
        <p className="text-sm text-ink">{bookingSummary(booking)}</p>
        <PixPayment pix={booking.pix} hasAmount={booking.priceCents !== null} />
        {waHref && (
          <a
            href={waHref}
            target="_blank"
            rel="noopener noreferrer"
            className="flex w-full items-center justify-center rounded-xl bg-lime px-4 py-2.5 text-sm font-bold text-turf-deep transition hover:brightness-95"
          >
            Enviar comprovante no WhatsApp
          </a>
        )}
        <Button type="button" variant="secondary" className="w-full" onClick={onClose}>
          Fechar
        </Button>
      </div>
    </Sheet>
  );
}

function PublicDateNav({
  today,
  lastDate,
  selectedDate,
  selectedDateLabel,
  onChange,
}: {
  today: string;
  lastDate: string;
  selectedDate: string;
  selectedDateLabel: string;
  onChange: (date: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const popoverRef = useRef<HTMLDivElement>(null);
  const prev = addDaysISO(selectedDate, -1);
  const next = addDaysISO(selectedDate, 1);
  const relative =
    selectedDate === today ? "Hoje" : selectedDate === addDaysISO(today, 1) ? "Amanhã" : null;

  useEffect(() => {
    if (!open) return;
    function onPointerDown(e: PointerEvent) {
      const target = e.target as Node;
      if (triggerRef.current?.contains(target)) return;
      if (popoverRef.current?.contains(target)) return;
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

  const arrowClass =
    "shrink-0 self-center rounded-xl px-3 py-2.5 text-base font-semibold text-turf transition hover:bg-lime-soft/70 disabled:cursor-not-allowed disabled:text-muted/30 disabled:hover:bg-transparent";

  return (
    <nav
      aria-label="Escolher dia"
      className="flex items-stretch gap-1 rounded-2xl border border-line bg-white/80 p-1.5 animate-fade-up"
    >
      <button
        type="button"
        onClick={() => onChange(prev)}
        disabled={selectedDate <= today}
        className={arrowClass}
        aria-label="Dia anterior"
      >
        ←
      </button>

      <button
        ref={triggerRef}
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        aria-haspopup="dialog"
        aria-label={`Escolher data. Selecionado: ${selectedDateLabel}`}
        className="flex min-w-0 flex-1 items-center justify-center gap-2.5 rounded-xl px-2 py-1.5 transition hover:bg-lime-soft/60 active:scale-[0.99]"
      >
        <CalendarIcon />
        <span className="min-w-0 text-left leading-tight">
          {relative && (
            <span className="block text-[11px] font-semibold uppercase tracking-wide text-turf">
              {relative}
            </span>
          )}
          <span className="block truncate font-display text-base font-bold text-ink sm:text-lg">
            {selectedDateLabel}
          </span>
        </span>
      </button>

      <button
        type="button"
        onClick={() => onChange(next)}
        disabled={selectedDate >= lastDate}
        className={arrowClass}
        aria-label="Próximo dia"
      >
        →
      </button>

      {open && (
        <DatePickerPopover
          popoverRef={popoverRef}
          anchorRef={triggerRef}
          selected={selectedDate}
          today={today}
          minDate={today}
          maxDate={lastDate}
          onSelect={(d) => {
            setOpen(false);
            onChange(d);
          }}
          onClose={() => setOpen(false)}
        />
      )}
    </nav>
  );
}

function CalendarIcon() {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 24 24"
      className="h-5 w-5 shrink-0 text-turf"
      fill="none"
      stroke="currentColor"
      strokeWidth={2}
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <rect x="3" y="4.5" width="18" height="16.5" rx="2.5" />
      <path d="M16 2.5v4M8 2.5v4M3 9.5h18" />
    </svg>
  );
}

export type PublicFieldView = PublicFieldSlots & {
  description: string | null;
  photoUrl: string | null;
  category: FieldCategory;
  balls: BallOffers;
};

const CATEGORY_COUNT_LABEL: Record<FieldCategory, [string, string]> = {
  futebol: ["campo", "campos"],
  areia: ["quadra", "quadras"],
  evento: ["espaço", "espaços"],
};

const IN_PLACE_LABEL: Record<FieldCategory, string> = {
  futebol: "neste campo",
  areia: "nesta quadra",
  evento: "neste espaço",
};

function CategoryPicker({
  categories,
  fields,
  value,
  onChange,
}: {
  categories: FieldCategory[];
  fields: PublicFieldView[];
  value: FieldCategory | null;
  onChange: (category: FieldCategory) => void;
}) {
  return (
    <div className="space-y-2 animate-fade-up">
      <p id="category-label" className="text-sm font-semibold text-ink">
        O que você quer reservar?
      </p>
      <div role="radiogroup" aria-labelledby="category-label" className="grid grid-cols-2 gap-2">
        {categories.map((category) => {
          const active = category === value;
          const count = fields.filter((f) => f.category === category).length;
          const [one, many] = CATEGORY_COUNT_LABEL[category];
          return (
            <button
              key={category}
              type="button"
              role="radio"
              aria-checked={active}
              onClick={() => onChange(category)}
              className={[
                "rounded-2xl border px-3 text-left transition",
                value ? "py-2.5" : "py-4",
                active
                  ? "border-turf bg-turf text-on-turf shadow-sm"
                  : "border-line bg-white/80 text-ink hover:border-turf/40 hover:bg-lime-soft/60",
              ].join(" ")}
            >
              <span className="block font-display text-sm font-bold sm:text-base">
                {FIELD_CATEGORY_LABEL[category]}
              </span>
              <span className={`block text-xs ${active ? "text-on-turf/80" : "text-muted"}`}>
                {count} {count === 1 ? one : many}
              </span>
            </button>
          );
        })}
      </div>
    </div>
  );
}

function FieldPhoto({ url, fieldName }: { url: string; fieldName: string }) {
  const [open, setOpen] = useState(false);

  useEffect(() => {
    if (!open) return;
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") setOpen(false);
    }
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [open]);

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="-mx-4 -mt-4 mb-3 block w-[calc(100%+2rem)] overflow-hidden rounded-t-2xl bg-sand"
        aria-label={`Ver foto do ${fieldName} em tamanho grande`}
      >
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src={url}
          alt={`Foto do ${fieldName}`}
          loading="lazy"
          decoding="async"
          className="aspect-[2/1] w-full object-cover sm:aspect-[5/2]"
        />
      </button>
      {open &&
        createPortal(
          <div
            role="dialog"
            aria-modal="true"
            aria-label={`Foto do ${fieldName}`}
            className="fixed inset-0 z-50 flex items-center justify-center bg-black/85 p-4 animate-fade-in"
            onClick={() => setOpen(false)}
          >
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={url} alt={`Foto do ${fieldName}`} className="max-h-full max-w-full rounded-xl object-contain" />
            <button
              type="button"
              onClick={() => setOpen(false)}
              className="absolute right-4 top-4 rounded-full bg-white/90 px-3 py-1.5 text-sm font-semibold text-ink"
            >
              Fechar
            </button>
          </div>,
          document.body,
        )}
    </>
  );
}

export function PublicBookingBoard({
  slug,
  venue,
  chargeMode = "none",
  durationOptions,
  minNotice,
  today,
  lastDate,
  selectedDate,
  selectedDateLabel,
  fields,
  closedDay = false,
  pricing = SIMPLE_PRICING,
}: {
  slug: string;
  venue: { name: string; address: string | null; phone: string | null; logoUrl: string | null };
  /** none | pix_static | mercadopago */
  chargeMode?: "none" | "pix_static" | "mercadopago";
  durationOptions: number[];
  minNotice: ShiftNotice;
  today: string;
  lastDate: string;
  selectedDate: string;
  selectedDateLabel: string;
  fields: PublicFieldView[];
  /** A arena não abre no dia escolhido */
  closedDay?: boolean;
  /** Tabela de preços dos esportes de areia */
  pricing?: VenuePricing;
}) {
  const acceptsPix = chargeMode === "pix_static";
  const acceptsMp = chargeMode === "mercadopago";
  const router = useRouter();
  const [navigating, startNavigation] = useTransition();
  const [selected, setSelected] = useState<SelectedSlot | null>(null);
  const [duration, setDuration] = useState(durationOptions[0]);
  const [eventHours, setEventHours] = useState(1);
  const [saved, setSaved] = useState<SavedBooking[]>([]);
  const [pixFor, setPixFor] = useState<SavedBooking | null>(null);

  const [statuses, setStatuses] = useState<Record<string, PublicBookingStatus>>({});

  useEffect(() => {
    setSaved(loadSavedBookings(slug, today));
  }, [slug, today]);

  const tokensKey = saved
    .map((b) => b.token)
    .filter(Boolean)
    .join(",");

  useEffect(() => {
    if (!tokensKey) return;
    const tokens = tokensKey.split(",");
    let active = true;
    async function refresh() {
      try {
        const result = await getPublicBookingStatusesAction(slug, tokens);
        if (active) setStatuses(result);
      } catch {
        // Sem rede: mantém o último status conhecido.
      }
    }
    refresh();
    function onVisible() {
      if (document.visibilityState === "visible") refresh();
    }
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      active = false;
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [slug, tokensKey]);

  const contactHref = venue.phone
    ? whatsappHref(venue.phone, "Olá! Vim pelo link de reservas.")
    : null;

  const categories = FIELD_CATEGORIES.filter((c) => fields.some((f) => f.category === c));
  const needsCategory = categories.length > 1;
  const [category, setCategory] = useState<FieldCategory | null>(null);
  const showSlots = !needsCategory || category !== null;
  const visibleFields = needsCategory ? fields.filter((f) => f.category === category) : fields;
  const isEvent = hasFlexibleDuration((needsCategory ? category : categories[0]) ?? "futebol");
  const maxEventHours = Math.max(
    1,
    Math.floor(Math.max(0, ...visibleFields.flatMap((f) => f.starts.map((s) => s.freeMinutes))) / 60),
  );
  const hours = Math.min(eventHours, maxEventHours);
  const activeDuration = isEvent ? hours * 60 : duration;

  const fieldsForDuration = visibleFields.map((field) => {
    const freeStarts = field.starts.filter((s) => s.freeMinutes >= activeDuration);
    const starts = (freeStarts.length > 0 ? freeStarts : field.starts).map((s) => s.startMinute);
    return { ...field, freeStarts, price: priceRange(field, pricing, selectedDate, starts, activeDuration) };
  });
  const totalFree = fieldsForDuration.reduce((n, f) => n + f.freeStarts.length, 0);

  function goToDate(date: string) {
    if (date === selectedDate || date < today || date > lastDate) return;
    startNavigation(() => {
      router.push(`/a/${slug}/reservar?date=${date}`, { scroll: false });
    });
  }

  return (
    <main className="field-atmosphere min-h-dvh">
      <div className="mx-auto max-w-2xl space-y-5 px-4 pb-16 pt-6 sm:pt-10">
        <header className="space-y-1 animate-fade-up">
          <div className="flex items-center gap-3 sm:gap-4">
            {venue.logoUrl && (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={venue.logoUrl}
                alt=""
                className="h-16 w-16 shrink-0 rounded-2xl border border-line bg-white object-contain sm:h-20 sm:w-20"
              />
            )}
            <div className="min-w-0 space-y-1">
              <p className="text-xs font-semibold uppercase tracking-wide text-turf">Reservar horário</p>
              <h1 className="font-display text-2xl font-bold text-ink sm:text-3xl">{venue.name}</h1>
            </div>
          </div>
          {venue.address && <p className="text-sm text-muted">{venue.address}</p>}
          <p className="text-xs text-muted">
            Antecedência mínima para reservar: {shiftNoticeSummary(minNotice)}.
          </p>
          {contactHref && (
            <a
              href={contactHref}
              target="_blank"
              rel="noopener noreferrer"
              className="mt-2 inline-flex items-center gap-1.5 rounded-xl border border-turf/25 bg-white/80 px-3 py-1.5 text-sm font-semibold text-turf transition hover:bg-lime-soft/60"
            >
              <WhatsAppIcon className="h-4 w-4" />
              Falar com a arena
            </a>
          )}
        </header>

        {saved.length > 0 && (
          <SavedBookingsList
            bookings={saved}
            statuses={statuses}
            venuePhone={venue.phone}
            slug={slug}
            onShowPix={setPixFor}
          />
        )}

        {needsCategory && (
          <CategoryPicker
            categories={categories}
            fields={fields}
            value={category}
            onChange={setCategory}
          />
        )}

        {showSlots && (
          <PublicDateNav
            today={today}
            lastDate={lastDate}
            selectedDate={selectedDate}
            selectedDateLabel={selectedDateLabel}
            onChange={goToDate}
          />
        )}

        <div className={showSlots ? "space-y-2 animate-fade-up" : "hidden"}>
          <p id="duration-label" className="text-sm font-semibold text-ink">
            {isEvent ? "Por quantas horas?" : "Quanto tempo de jogo?"}
          </p>
          {isEvent ? (
            <div
              role="group"
              aria-labelledby="duration-label"
              className="flex items-center justify-between gap-2 rounded-2xl border border-line bg-white/80 p-1"
            >
              <button
                type="button"
                aria-label="Uma hora a menos"
                disabled={hours <= 1}
                onClick={() => setEventHours(hours - 1)}
                className="h-11 w-14 rounded-xl text-xl font-bold text-ink transition hover:bg-lime-soft/60 disabled:opacity-30"
              >
                −
              </button>
              <span aria-live="polite" className="font-display text-lg font-bold tabular-nums text-ink">
                {formatDuration(activeDuration)}
              </span>
              <button
                type="button"
                aria-label="Uma hora a mais"
                disabled={hours >= maxEventHours}
                onClick={() => setEventHours(hours + 1)}
                className="h-11 w-14 rounded-xl text-xl font-bold text-ink transition hover:bg-lime-soft/60 disabled:opacity-30"
              >
                +
              </button>
            </div>
          ) : (
            <div
              role="radiogroup"
              aria-labelledby="duration-label"
              className="grid gap-1 rounded-2xl border border-line bg-white/80 p-1"
              style={{ gridTemplateColumns: `repeat(${durationOptions.length}, minmax(0, 1fr))` }}
            >
              {durationOptions.map((option) => {
                const active = option === duration;
                return (
                  <button
                    key={option}
                    type="button"
                    role="radio"
                    aria-checked={active}
                    onClick={() => setDuration(option)}
                    className={[
                      "rounded-xl px-3 py-2.5 text-sm font-bold tabular-nums transition",
                      active
                        ? "bg-turf text-on-turf shadow-sm"
                        : "text-ink hover:bg-lime-soft/60",
                    ].join(" ")}
                  >
                    {formatDuration(option)}
                  </button>
                );
              })}
            </div>
          )}
        </div>

        <section
          aria-busy={navigating}
          className={`space-y-4 transition-opacity ${navigating ? "opacity-50" : ""} ${showSlots ? "" : "hidden"}`}
        >
          <h2 className="font-display text-lg font-bold text-ink">Horários disponíveis</h2>

          {totalFree === 0 ? (
            <div className="rounded-2xl border border-line bg-white/70 px-4 py-6 text-center">
              <p className="text-sm font-semibold text-ink">
                {closedDay
                  ? "A arena não abre neste dia"
                  : `Nenhum horário livre de ${formatDuration(activeDuration)} neste dia`}
              </p>
              <p className="mt-1 text-sm text-muted">
                {activeDuration > 60 && !closedDay
                  ? "Tente um tempo menor ou toque na data acima para escolher outro dia."
                  : "Toque na data acima para escolher outro dia."}
              </p>
            </div>
          ) : (
            fieldsForDuration.map((field) => (
              <div key={field.fieldId} className="rounded-2xl border border-line bg-white/80 p-4">
                {field.photoUrl && <FieldPhoto url={field.photoUrl} fieldName={field.fieldName} />}
                <div className="mb-3 flex items-baseline justify-between gap-2">
                  <div>
                    <h3 className="font-display text-base font-bold text-ink">{field.fieldName}</h3>
                    <p className="text-xs font-semibold tabular-nums text-turf">
                      {field.price === null
                        ? "Valor a combinar com a arena"
                        : `${field.price.min === field.price.max ? "" : "A partir de "}${formatBRL(field.price.min)} por ${formatDuration(activeDuration)}`}
                    </p>
                  </div>
                  <span className="text-xs text-muted">
                    {field.freeStarts.length} {field.freeStarts.length === 1 ? "livre" : "livres"}
                  </span>
                </div>
                {field.description && (
                  <p className="-mt-1 mb-3 whitespace-pre-line text-sm leading-relaxed text-muted">
                    {field.description}
                  </p>
                )}
                {rentalText(field) && <p className="-mt-1 mb-3 text-xs text-muted">{rentalText(field)}</p>}
                {field.freeStarts.length === 0 ? (
                  <p className="rounded-xl bg-sand px-3 py-2.5 text-sm text-muted">
                    Sem horário livre de {formatDuration(activeDuration)} {IN_PLACE_LABEL[field.category]}.
                  </p>
                ) : (
                  <ul className="grid grid-cols-4 gap-2 sm:grid-cols-6">
                    {field.freeStarts.map((start) => {
                      const endMinute = start.startMinute + activeDuration;
                      return (
                        <li key={start.startMinute}>
                          <button
                            type="button"
                            disabled={navigating}
                            onClick={() =>
                              setSelected({
                                fieldId: field.fieldId,
                                fieldName: field.fieldName,
                                startMinute: start.startMinute,
                                endMinute,
                                hourlyPriceCents: field.hourlyPriceCents,
                                priceTable: field.priceTable,
                                category: field.category,
                                balls: field.balls,
                              })
                            }
                            aria-label={`${field.fieldName}, ${minuteToTime(start.startMinute)} às ${minuteToTime(endMinute)}`}
                            className="w-full rounded-xl border border-turf/25 bg-white px-1 py-2 text-sm font-semibold tabular-nums text-turf transition hover:border-turf hover:bg-lime-soft/60 active:scale-[0.98]"
                          >
                            {minuteToTime(start.startMinute)}
                          </button>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </div>
            ))
          )}
        </section>
      </div>

      {selected && (
        <BookingSheet
          slug={slug}
          date={selectedDate}
          slot={selected}
          pricing={pricing}
          venue={venue}
          acceptsPix={acceptsPix}
          acceptsMp={acceptsMp}
          onBooked={(booking, pix, token, awaitsMp) =>
            setSaved(saveBooking(slug, today, booking, pix, token, awaitsMp))
          }
          onClose={(changed) => {
            setSelected(null);
            if (changed) router.refresh();
          }}
        />
      )}

      {pixFor && (
        <SavedPixSheet booking={pixFor} venuePhone={venue.phone} onClose={() => setPixFor(null)} />
      )}
    </main>
  );
}

function BookingSheet({
  slug,
  date,
  slot,
  pricing,
  venue,
  acceptsPix,
  acceptsMp,
  onBooked,
  onClose,
}: {
  slug: string;
  date: string;
  slot: SelectedSlot;
  pricing: VenuePricing;
  venue: { name: string; phone: string | null };
  acceptsPix: boolean;
  acceptsMp: boolean;
  onBooked: (booking: Confirmed, pix: ConfirmedPix, token: string, awaitsMp: boolean) => void;
  onClose: (changed: boolean) => void;
}) {
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [slotTaken, setSlotTaken] = useState(false);
  const [confirmed, setConfirmed] = useState<Confirmed | null>(null);
  const [pix, setPix] = useState<ConfirmedPix>(null);
  const [redirectingMp, setRedirectingMp] = useState(false);
  const [sport, setSport] = useState<SandSport | null>(null);
  const [wantsBall, setWantsBall] = useState(false);
  const range = `${minuteToTime(slot.startMinute)}–${minuteToTime(slot.endMinute)}`;
  const ball =
    slot.category === "areia"
      ? sport === "volei"
        ? slot.balls.volei
        : sport === "futevolei"
          ? slot.balls.futevolei
          : null
      : slot.category === "futebol"
        ? slot.balls.futebol
        : null;
  const ballCents = wantsBall && ball ? ball.cents : 0;
  const slotCents = slotPrice(slot, pricing, date, slot.startMinute, slot.endMinute, sport);
  const totalCents = slotCents === null ? null : slotCents + ballCents;
  // Na areia o valor depende do esporte: antes de escolher, mostra a faixa de valores.
  const priceSpan =
    slot.category === "areia" && !sport
      ? priceRange(slot, pricing, date, [slot.startMinute], slot.endMinute - slot.startMinute)
      : null;

  function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setError(null);
    const fd = new FormData(e.currentTarget);
    startTransition(async () => {
      const result = await createPublicBookingAction(slug, fd);
      if (result.ok) {
        onBooked(result.booking, result.pix, result.statusToken, result.chargeMode === "mercadopago");
        if (result.checkoutUrl) {
          setRedirectingMp(true);
          window.location.assign(result.checkoutUrl);
          return;
        }
        setConfirmed(result.booking);
        setPix(result.pix);
        return;
      }
      setError(result.error);
      setSlotTaken(!!result.slotTaken);
    });
  }

  if (redirectingMp) {
    return (
      <Sheet title="Abrindo o pagamento" onClose={() => onClose(true)}>
        <p className="text-sm text-ink">Redirecionando para o Mercado Pago…</p>
      </Sheet>
    );
  }

  if (confirmed) {
    const confirmedRange = `${minuteToTime(confirmed.startMinute)}–${minuteToTime(confirmed.endMinute)}`;
    const summary = bookingSummary(confirmed);
    const waHref = venue.phone
      ? whatsappHref(
          venue.phone,
          pix
            ? `Olá! Reservei pelo link: ${summary}. Segue o comprovante do Pix.`
            : `Olá! Acabei de reservar pelo link: ${summary}.`,
        )
      : null;
    return (
      <Sheet title={pix ? "Falta o pagamento" : "Reserva enviada"} onClose={() => onClose(true)}>
        <div className="space-y-3">
          <div className="rounded-xl border border-turf/30 bg-lime-soft/60 p-3">
            <p className="font-display text-base font-bold text-turf-deep">
              {confirmed.fieldName}
              {sandSportLabel(confirmed.sandSport) ? ` · ${sandSportLabel(confirmed.sandSport)}` : ""}
            </p>
            <p className="text-sm font-semibold text-ink">{formatDateLabel(confirmed.date)}</p>
            <p className="font-sans text-sm font-semibold tabular-nums text-turf">{confirmedRange}</p>
            <p className="mt-1.5 text-sm text-ink">
              {confirmed.priceCents !== null ? (
                <>
                  Valor: <span className="font-bold tabular-nums">{formatBRL(confirmed.priceCents)}</span>
                  {pix ? " — pague pelo Pix abaixo." : " — pague direto na arena."}
                </>
              ) : (
                "Valor a combinar com a arena."
              )}
            </p>
            {confirmed.ballRentalCents && (
              <p className="text-xs text-muted">
                Inclui aluguel de{" "}
                {confirmed.sandSport === "volei"
                  ? "bola de vôlei"
                  : confirmed.sandSport === "futevolei"
                    ? "bola de futevôlei"
                    : "bola"}{" "}
                ({formatBRL(confirmed.ballRentalCents)}).
              </p>
            )}
          </div>
          {pix ? (
            <p className="rounded-xl bg-lime-soft/60 px-3 py-2 text-sm text-ink">
              Seu horário só é <strong>confirmado depois do pagamento</strong>. Pague pelo Pix e
              envie o comprovante.
            </p>
          ) : (
            <p className="text-sm text-muted">Aguardando a confirmação da arena.</p>
          )}
          {pix && <PixPayment pix={pix} hasAmount={confirmed.priceCents !== null} />}
          {waHref ? (
            <a
              href={waHref}
              target="_blank"
              rel="noopener noreferrer"
              className="flex w-full items-center justify-center rounded-xl bg-lime px-4 py-2.5 text-sm font-bold text-turf-deep transition hover:brightness-95"
            >
              {pix ? "Enviar comprovante no WhatsApp" : "Avisar a arena no WhatsApp"}
            </a>
          ) : (
            pix && (
              <p className="text-xs text-muted">Guarde o comprovante e mostre na arena.</p>
            )
          )}
          <Button type="button" variant="secondary" className="w-full" onClick={() => onClose(true)}>
            Fechar
          </Button>
        </div>
      </Sheet>
    );
  }

  return (
    <Sheet title="Confirmar reserva" onClose={() => !pending && onClose(slotTaken)}>
      <form onSubmit={onSubmit} className="space-y-3">
        <div className="rounded-xl border border-line bg-white/80 p-3">
          <p className="font-display text-base font-bold text-ink">{slot.fieldName}</p>
          <p className="text-sm text-muted">{formatDateLabel(date)}</p>
          <p className="font-sans text-sm font-semibold tabular-nums text-turf">{range}</p>
          <p className="mt-1.5 text-sm text-ink">
            {priceSpan ? (
              priceSpan.min === priceSpan.max ? (
                <>
                  Valor: <span className="font-bold tabular-nums">{formatBRL(priceSpan.min)}</span> (
                  {formatDuration(slot.endMinute - slot.startMinute)})
                </>
              ) : (
                <>
                  Valor: de <span className="font-bold tabular-nums">{formatBRL(priceSpan.min)}</span> a{" "}
                  <span className="font-bold tabular-nums">{formatBRL(priceSpan.max)}</span>, conforme o esporte.
                </>
              )
            ) : totalCents !== null ? (
              <>
                Valor: <span className="font-bold tabular-nums">{formatBRL(totalCents)}</span>{" "}
                ({formatDuration(slot.endMinute - slot.startMinute)}
                {ballCents > 0 ? " + bola" : ""})
              </>
            ) : (
              "Valor a combinar com a arena."
            )}
          </p>
        </div>

        {slot.category === "areia" && (
          <fieldset className="space-y-2">
            <legend className="text-sm font-medium text-ink">
              Para jogar o quê?
              <span className="ml-0.5 text-danger" aria-hidden>
                *
              </span>
            </legend>
            <div className="grid grid-cols-3 gap-2">
              {SAND_SPORTS.map((option) => (
                <label
                  key={option}
                  className={`cursor-pointer rounded-xl border px-2 py-2.5 text-center text-sm font-semibold transition ${
                    sport === option
                      ? "border-turf bg-turf text-on-turf"
                      : "border-line bg-white text-ink hover:border-turf/40"
                  }`}
                >
                  <input
                    type="radio"
                    name="sandSport"
                    value={option}
                    required
                    checked={sport === option}
                    disabled={slotTaken}
                    onChange={() => {
                      setSport(option);
                      setWantsBall(false);
                    }}
                    className="sr-only"
                  />
                  {SAND_SPORT_LABEL[option]}
                </label>
              ))}
            </div>
          </fieldset>
        )}

        {ball && (
          <label className="flex cursor-pointer items-center gap-3 rounded-xl border border-line bg-white/80 p-3">
            <input
              type="checkbox"
              name="ballRental"
              checked={wantsBall}
              onChange={(e) => setWantsBall(e.target.checked)}
              disabled={slotTaken}
              className="h-5 w-5 shrink-0 accent-[var(--turf)]"
            />
            <span className="min-w-0 flex-1 text-sm font-semibold text-ink">Alugar {ball.label.toLowerCase()}</span>
            <span className="shrink-0 text-sm font-bold tabular-nums text-turf">+ {formatBRL(ball.cents)}</span>
          </label>
        )}

        <input type="hidden" name="fieldId" value={slot.fieldId} />
        <input type="hidden" name="date" value={date} />
        <input type="hidden" name="startMinute" value={slot.startMinute} />
        <input type="hidden" name="durationMinutes" value={slot.endMinute - slot.startMinute} />

        <div aria-hidden className="hidden">
          <label>
            Website
            <input type="text" name="website" tabIndex={-1} autoComplete="off" defaultValue="" />
          </label>
        </div>

        <Input
          label="Seu nome"
          name="responsibleName"
          required
          minLength={2}
          maxLength={80}
          autoComplete="name"
          disabled={slotTaken}
        />
        <PhoneInput label="WhatsApp" required />
        <Textarea
          label="Observação"
          name="notes"
          maxLength={300}
          placeholder="Opcional"
          disabled={slotTaken}
        />

        {acceptsPix && !slotTaken && (
          <p className="rounded-xl bg-lime-soft/60 px-3 py-2 text-sm text-ink">
            O horário só é <strong>confirmado depois do pagamento</strong>. Ao enviar seus dados,
            mostramos o Pix da arena para você pagar e mandar o comprovante.
          </p>
        )}
        {acceptsMp && !slotTaken && (
          <p className="rounded-xl bg-lime-soft/60 px-3 py-2 text-sm text-ink">
            Em seguida você será direcionado ao <strong>Mercado Pago</strong> para pagar com Pix ou
            cartão. O horário fica confirmado automaticamente após o pagamento.
          </p>
        )}

        {error && (
          <p role="alert" className="rounded-xl bg-danger/10 px-3 py-2 text-sm text-danger">
            {error}
          </p>
        )}

        {slotTaken ? (
          <Button type="button" className="w-full" onClick={() => onClose(true)}>
            Escolher outro horário
          </Button>
        ) : (
          <Button type="submit" className="w-full" disabled={pending}>
            {pending
              ? "Reservando…"
              : acceptsPix || acceptsMp
                ? "Continuar para o pagamento"
                : "Confirmar reserva"}
          </Button>
        )}
      </form>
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

  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") onClose();
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  if (!mounted) return null;

  return createPortal(
    <div className="fixed inset-0 z-[100] flex items-end justify-center sm:items-center sm:p-4">
      <button
        type="button"
        className="absolute inset-0 bg-ink/40 animate-fade-in"
        aria-label="Fechar"
        onClick={onClose}
      />
      <div
        role="dialog"
        aria-modal="true"
        aria-label={title}
        className="relative z-10 max-h-[90dvh] w-full max-w-md overflow-y-auto rounded-t-2xl border border-line bg-sand p-4 shadow-xl animate-sheet-up sm:rounded-2xl sm:animate-fade-up"
      >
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
