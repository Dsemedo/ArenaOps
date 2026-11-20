import { prisma } from "./db";
import { addDaysISO, isISODate } from "./time";
import { ensureWeeklyBookingsForDate } from "./weekly";
import { ensureClassBookingsForDate } from "./classes";
import { ensureDayUseBookingsForDate } from "./day-use";
import { expireStaleMpBookingsForVenue } from "./mp-payment";
import { fieldCategoryOf, hasFlexibleDuration, type FieldCategory } from "./field-category";
import { closedRangesFor } from "./closures";
import { hoursOnDate, venueWeekHours } from "./venue-hours";
import { parsePriceTable, type PriceTable } from "./pricing";
import {
  NOTICE_PREVIOUS_DAY,
  noticeForStart,
  normalizeMinNotice,
  venueShiftNotice,
} from "./notice-shifts";
import {
  DEFAULT_SLOT_RULES,
  PUBLIC_MAX_DURATION_MINUTES,
  PUBLIC_MIN_DURATION_MINUTES,
  publicDurationOptions,
  publicSlotRules,
  type PublicSlotRules,
} from "./public-slot-rules";

export const PUBLIC_BOOKING_DAYS_AHEAD = 14;
/** Espaço de evento: horas cheias, de 1h até o fechamento. */
export const PUBLIC_EVENT_STEP_MINUTES = 60;
/** Reservas futuras pelo link por telefone, por arena. */
export const PUBLIC_MAX_UPCOMING_PER_PHONE = 2;
/** Teto de reservas pelo link por arena numa janela curta (contém spam em massa). */
export const PUBLIC_VENUE_BURST_LIMIT = 15;
export const PUBLIC_VENUE_BURST_WINDOW_MINUTES = 10;
/**
 * Tentativas de reserva pelo link por IP em 15 min, somando todas as arenas. Folgado de propósito:
 * operadora de celular e Wi-Fi da arena põem muitos clientes atrás do mesmo IP.
 */
export const PUBLIC_MAX_ATTEMPTS_PER_IP = 20;

/** `freeMinutes`: minutos livres a partir do início, limitado à maior duração permitida. */
export type PublicStart = { startMinute: number; freeMinutes: number };

export type PublicFieldSlots = {
  fieldId: string;
  fieldName: string;
  hourlyPriceCents: number | null;
  /** Futebol: tabela do campo (areia usa a tabela do esporte, da arena) */
  priceTable: PriceTable | null;
  starts: PublicStart[];
};

export function isPublicDuration(
  value: number,
  category: FieldCategory,
  rules: PublicSlotRules = DEFAULT_SLOT_RULES,
): boolean {
  if (hasFlexibleDuration(category)) {
    return value >= PUBLIC_EVENT_STEP_MINUTES && value % PUBLIC_EVENT_STEP_MINUTES === 0;
  }
  return publicDurationOptions(rules).includes(value);
}

export function publicBookingLastDate(today: string): string {
  return addDaysISO(today, PUBLIC_BOOKING_DAYS_AHEAD - 1);
}

export function isPublicBookingDate(date: string, today: string): boolean {
  if (!isISODate(date)) return false;
  return date >= today && date <= publicBookingLastDate(today);
}

/** Inícios possíveis: de 30 em 30 (ou de hora em hora) a partir da abertura, cabendo ao menos a menor duração. */
export function buildStartGrid(
  openHour: number,
  closeHour: number,
  rules: PublicSlotRules = DEFAULT_SLOT_RULES,
): number[] {
  const close = closeHour * 60;
  const grid: number[] = [];
  for (let start = openHour * 60; start + PUBLIC_MIN_DURATION_MINUTES <= close; start += rules.startStepMinutes) {
    grid.push(start);
  }
  return grid;
}

export function isValidPublicRange(
  openHour: number,
  closeHour: number,
  startMinute: number,
  durationMinutes: number,
  category: FieldCategory,
  rules: PublicSlotRules = DEFAULT_SLOT_RULES,
): boolean {
  if (!isPublicDuration(durationMinutes, category, rules)) return false;
  if (startMinute < openHour * 60) return false;
  if ((startMinute - openHour * 60) % rules.startStepMinutes !== 0) return false;
  return startMinute + durationMinutes <= closeHour * 60;
}

function freeMinutesFrom(
  startMinute: number,
  closeMinute: number,
  maxDurationMinutes: number,
  taken: { startMinute: number; endMinute: number }[],
): number {
  let limit = Math.min(closeMinute, startMinute + maxDurationMinutes);
  for (const b of taken) {
    if (b.startMinute <= startMinute && b.endMinute > startMinute) return 0;
    if (b.startMinute > startMinute && b.startMinute < limit) limit = b.startMinute;
  }
  return limit - startMinute;
}

function daysBetween(fromISO: string, toISO: string): number {
  return Math.round((Date.parse(`${toISO}T00:00:00Z`) - Date.parse(`${fromISO}T00:00:00Z`)) / 86_400_000);
}

/**
 * O horário começa pelo menos `minNoticeMinutes` depois de agora (atravessa a meia-noite).
 * Com `NOTICE_PREVIOUS_DAY`, só vale para datas a partir de amanhã.
 */
export function isSlotBookableNow(
  date: string,
  startMinute: number,
  now: { date: string; minute: number },
  minNoticeMinutes: number,
): boolean {
  const notice = normalizeMinNotice(minNoticeMinutes);
  if (notice === NOTICE_PREVIOUS_DAY) return date > now.date;
  const minutesUntilStart = daysBetween(now.date, date) * 24 * 60 + startMinute - now.minute;
  return minutesUntilStart >= notice;
}

type VenueForAvailability = {
  id: string;
  openHour: number;
  closeHour: number;
  weekHours: unknown;
  publicMinNoticeMorningMinutes: number;
  publicMinNoticeAfternoonMinutes: number;
  publicMinNoticeEveningMinutes: number;
  publicStartStepMinutes: number;
  publicHalfHourDurations: boolean;
  fields: {
    id: string;
    name: string;
    active: boolean;
    hourlyPriceCents: number | null;
    priceTable: unknown;
    category: string;
  }[];
};

/**
 * Disponibilidade pública de um dia. Só devolve horários e livre/ocupado —
 * nunca nomes ou telefones de quem já marcou.
 */
export async function getPublicAvailability(
  venue: VenueForAvailability,
  date: string,
  now: { date: string; minute: number },
): Promise<PublicFieldSlots[]> {
  const activeFields = venue.fields.filter((f) => f.active);
  if (activeFields.length === 0) return [];
  const day = hoursOnDate(venueWeekHours(venue), date);

  await expireStaleMpBookingsForVenue(venue.id);
  await ensureWeeklyBookingsForDate(venue.id, date);
  await ensureClassBookingsForDate(venue.id, date);
  await ensureDayUseBookingsForDate(venue.id, date);

  const [bookings, closures] = await Promise.all([
    prisma.booking.findMany({
      where: {
        date,
        fieldId: { in: activeFields.map((f) => f.id) },
        status: "confirmed",
      },
      select: { fieldId: true, startMinute: true, endMinute: true },
    }),
    prisma.venueClosure.findMany({
      where: { venueId: venue.id, startDate: { lte: date }, endDate: { gte: date } },
      select: { startDate: true, endDate: true, startMinute: true, endMinute: true, fieldIds: true },
    }),
  ]);

  const notice = venueShiftNotice(venue);
  // Dia em que a arena não abre: os espaços aparecem sem nenhum horário.
  const grid = (day ? buildStartGrid(day.open, day.close, publicSlotRules(venue)) : []).filter((start) =>
    isSlotBookableNow(date, start, now, noticeForStart(notice, start)),
  );
  const closeMinute = (day?.close ?? 0) * 60;

  return activeFields.map((field) => {
    const taken = [
      ...bookings.filter((b) => b.fieldId === field.id),
      ...closedRangesFor(closures, field.id, date),
    ];
    const maxDuration = hasFlexibleDuration(fieldCategoryOf(field.category))
      ? closeMinute
      : PUBLIC_MAX_DURATION_MINUTES;
    return {
      fieldId: field.id,
      fieldName: field.name,
      hourlyPriceCents: field.hourlyPriceCents,
      priceTable: parsePriceTable(field.priceTable),
      starts: grid.map((startMinute) => ({
        startMinute,
        freeMinutes: freeMinutesFrom(startMinute, closeMinute, maxDuration, taken),
      })),
    };
  });
}
