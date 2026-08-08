import { format, parseISO, addDays, getDay } from "date-fns";
import { ptBR } from "date-fns/locale";

export function todayISO(): string {
  return format(new Date(), "yyyy-MM-dd");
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
