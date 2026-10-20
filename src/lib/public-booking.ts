import { prisma } from "./db";
import { addDaysISO, isISODate } from "./time";
import { ensureWeeklyBookingsForDate } from "./weekly";
import { ensureClassBookingsForDate } from "./classes";
import { fieldCategoryOf, hasFlexibleDuration, type FieldCategory } from "./field-category";

export const PUBLIC_BOOKING_DAYS_AHEAD = 14;
export const PUBLIC_DURATION_OPTIONS = [60, 90, 120] as const;
export const PUBLIC_MIN_DURATION_MINUTES = PUBLIC_DURATION_OPTIONS[0];
export const PUBLIC_MAX_DURATION_MINUTES = PUBLIC_DURATION_OPTIONS[PUBLIC_DURATION_OPTIONS.length - 1];
/** Espaço de evento: horas cheias, de 1h até o fechamento. */
export const PUBLIC_EVENT_STEP_MINUTES = 60;
export const PUBLIC_START_STEP_MINUTES = 30;
export const PUBLIC_MIN_NOTICE_OPTIONS = [30, 60, 120, 180, 300, 720, 1440, 2880] as const;
export const DEFAULT_PUBLIC_MIN_NOTICE_MINUTES = 30;
/** Reservas futuras pelo link por telefone, por arena. */
export const PUBLIC_MAX_UPCOMING_PER_PHONE = 2;
/** Teto de reservas pelo link por arena numa janela curta (contém spam em massa). */
export const PUBLIC_VENUE_BURST_LIMIT = 15;
export const PUBLIC_VENUE_BURST_WINDOW_MINUTES = 10;

/** `freeMinutes`: minutos livres a partir do início, limitado à maior duração permitida. */
export type PublicStart = { startMinute: number; freeMinutes: number };

export type PublicFieldSlots = {
  fieldId: string;
  fieldName: string;
  hourlyPriceCents: number | null;
  starts: PublicStart[];
};

export function isPublicDuration(value: number, category: FieldCategory): boolean {
  if (hasFlexibleDuration(category)) {
    return value >= PUBLIC_EVENT_STEP_MINUTES && value % PUBLIC_EVENT_STEP_MINUTES === 0;
  }
  return (PUBLIC_DURATION_OPTIONS as readonly number[]).includes(value);
}

export function normalizeMinNotice(value: number): number {
  return (PUBLIC_MIN_NOTICE_OPTIONS as readonly number[]).includes(value)
    ? value
    : DEFAULT_PUBLIC_MIN_NOTICE_MINUTES;
}

export function publicBookingLastDate(today: string): string {
  return addDaysISO(today, PUBLIC_BOOKING_DAYS_AHEAD - 1);
}

export function isPublicBookingDate(date: string, today: string): boolean {
  if (!isISODate(date)) return false;
  return date >= today && date <= publicBookingLastDate(today);
}

/** Inícios possíveis: de 30 em 30 min a partir da abertura, cabendo ao menos a menor duração. */
export function buildStartGrid(openHour: number, closeHour: number): number[] {
  const close = closeHour * 60;
  const grid: number[] = [];
  for (
    let start = openHour * 60;
    start + PUBLIC_MIN_DURATION_MINUTES <= close;
    start += PUBLIC_START_STEP_MINUTES
  ) {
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
): boolean {
  if (!isPublicDuration(durationMinutes, category)) return false;
  if (startMinute < openHour * 60) return false;
  if ((startMinute - openHour * 60) % PUBLIC_START_STEP_MINUTES !== 0) return false;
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

/** O horário começa pelo menos `minNoticeMinutes` depois de agora (atravessa a meia-noite). */
export function isSlotBookableNow(
  date: string,
  startMinute: number,
  now: { date: string; minute: number },
  minNoticeMinutes: number,
): boolean {
  const minutesUntilStart = daysBetween(now.date, date) * 24 * 60 + startMinute - now.minute;
  return minutesUntilStart >= normalizeMinNotice(minNoticeMinutes);
}

type VenueForAvailability = {
  id: string;
  openHour: number;
  closeHour: number;
  publicMinNoticeMinutes: number;
  fields: {
    id: string;
    name: string;
    active: boolean;
    hourlyPriceCents: number | null;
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

  await ensureWeeklyBookingsForDate(venue.id, date);
  await ensureClassBookingsForDate(venue.id, date);

  const bookings = await prisma.booking.findMany({
    where: {
      date,
      fieldId: { in: activeFields.map((f) => f.id) },
      status: "confirmed",
    },
    select: { fieldId: true, startMinute: true, endMinute: true },
  });

  const grid = buildStartGrid(venue.openHour, venue.closeHour).filter((start) =>
    isSlotBookableNow(date, start, now, venue.publicMinNoticeMinutes),
  );
  const closeMinute = venue.closeHour * 60;

  return activeFields.map((field) => {
    const taken = bookings.filter((b) => b.fieldId === field.id);
    const maxDuration = hasFlexibleDuration(fieldCategoryOf(field.category))
      ? closeMinute
      : PUBLIC_MAX_DURATION_MINUTES;
    return {
      fieldId: field.id,
      fieldName: field.name,
      hourlyPriceCents: field.hourlyPriceCents,
      starts: grid.map((startMinute) => ({
        startMinute,
        freeMinutes: freeMinutesFrom(startMinute, closeMinute, maxDuration, taken),
      })),
    };
  });
}
