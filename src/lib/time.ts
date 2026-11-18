import { format, parseISO, addDays, getDay } from "date-fns";
import { ptBR } from "date-fns/locale";

export const DEFAULT_ARENA_TIME_ZONE = "America/Sao_Paulo";

export function normalizeArenaTimeZone(tz?: string | null): string {
  const candidate = tz?.trim();
  if (!candidate) return DEFAULT_ARENA_TIME_ZONE;
  try {
    new Intl.DateTimeFormat("en-CA", { timeZone: candidate });
    return candidate;
  } catch {
    return DEFAULT_ARENA_TIME_ZONE;
  }
}

/** Data e minuto do dia no fuso da arena — o servidor (Vercel) roda em UTC. */
export function nowInArenaTimeZone(
  now: Date = new Date(),
  timeZone?: string | null,
): { date: string; minute: number } {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: normalizeArenaTimeZone(timeZone),
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(now);
  const get = (type: Intl.DateTimeFormatPartTypes) =>
    parts.find((p) => p.type === type)?.value ?? "00";
  return {
    date: `${get("year")}-${get("month")}-${get("day")}`,
    minute: Number(get("hour")) * 60 + Number(get("minute")),
  };
}

export function todayISO(
  nowOrTimeZone?: Date | string | null,
  timeZone?: string | null,
): string {
  if (nowOrTimeZone instanceof Date) {
    return nowInArenaTimeZone(nowOrTimeZone, timeZone).date;
  }
  return nowInArenaTimeZone(new Date(), nowOrTimeZone ?? timeZone).date;
}

/** "yyyy-MM-dd" que existe no calendário (recusa 2026-02-31, 2026-13-01 etc.). */
export function isISODate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const [y, m, d] = value.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
}

export type ArenaNow = { date: string; minute: number };

/** Meia-noite do dia no fuso da arena. */
export function arenaDayStart(dateISO: string, timeZone?: string | null): Date {
  const tz = normalizeArenaTimeZone(timeZone);
  if (tz === DEFAULT_ARENA_TIME_ZONE) {
    return new Date(`${dateISO}T00:00:00-03:00`);
  }
  const [y, m, d] = dateISO.split("-").map(Number);
  const probe = new Date(Date.UTC(y, m - 1, d, 12, 0, 0));
  const local = nowInArenaTimeZone(probe, tz);
  const offsetMinutes = (local.date > dateISO ? 1440 : local.date < dateISO ? -1440 : 0) + local.minute - 720;
  return new Date(Date.UTC(y, m - 1, d, 0, 0, 0) - offsetMinutes * 60_000);
}

/** O jogo já terminou? (data/hora no fuso da arena) */
export function hasEnded(
  date: string,
  endMinute: number,
  now: ArenaNow = nowInArenaTimeZone(),
): boolean {
  return date < now.date || (date === now.date && endMinute <= now.minute);
}

export function formatDateLabel(dateISO: string): string {
  const d = parseISO(dateISO);
  const label = format(d, "EEEE, dd/MM", { locale: ptBR });
  return label.charAt(0).toUpperCase() + label.slice(1);
}

export function formatCompactDateLabel(dateISO: string): string {
  const d = parseISO(dateISO);
  const label = format(d, "EEE, dd/MM", { locale: ptBR });
  return label.charAt(0).toUpperCase() + label.slice(1);
}

export function formatShortDate(dateISO: string): string {
  const d = parseISO(dateISO);
  return format(d, "dd/MM", { locale: ptBR });
}

export function weekdayOf(dateISO: string): number {
  return getDay(parseISO(dateISO));
}

export function addDaysISO(dateISO: string, days: number): string {
  return format(addDays(parseISO(dateISO), days), "yyyy-MM-dd");
}

export function formatNotice(minutes: number): string {
  if (minutes < 60) return `${minutes} min`;
  const hours = minutes / 60;
  return `${hours} ${hours === 1 ? "hora" : "horas"}`;
}

export function minuteToTime(minute: number): string {
  const h = Math.floor(minute / 60);
  const m = minute % 60;
  return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`;
}

export function timeToMinute(time: string): number {
  const [h, m] = time.split(":").map(Number);
  return h * 60 + m;
}

export function generateTimeOptions(openHour: number, closeHour: number, step = 15): string[] {
  const options: string[] = [];
  for (let m = openHour * 60; m <= closeHour * 60; m += step) {
    options.push(minuteToTime(m));
  }
  return options;
}

export function rangesOverlap(
  aStart: number,
  aEnd: number,
  bStart: number,
  bEnd: number,
): boolean {
  return aStart < bEnd && bStart < aEnd;
}

export type Gap = { startMinute: number; endMinute: number };

export function computeFreeGaps(
  openMinute: number,
  closeMinute: number,
  bookings: { startMinute: number; endMinute: number }[],
): Gap[] {
  const sorted = [...bookings].sort((a, b) => a.startMinute - b.startMinute);
  const gaps: Gap[] = [];
  let cursor = openMinute;
  for (const b of sorted) {
    if (b.startMinute > cursor) {
      gaps.push({ startMinute: cursor, endMinute: b.startMinute });
    }
    cursor = Math.max(cursor, b.endMinute);
  }
  if (cursor < closeMinute) {
    gaps.push({ startMinute: cursor, endMinute: closeMinute });
  }
  return gaps;
}

export function weekdayName(weekday: number): string {
  const names = ["Domingo", "Segunda", "Terça", "Quarta", "Quinta", "Sexta", "Sábado"];
  return names[weekday] ?? "";
}
