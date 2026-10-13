import {
  addMonths,
  addWeeks,
  differenceInCalendarDays,
  endOfMonth,
  endOfWeek,
  format,
  parseISO,
  startOfMonth,
  startOfWeek,
} from "date-fns";
import { prisma } from "./db";
import { priceForDuration } from "./money";
import { addDaysISO, hasEnded, rangesOverlap, weekdayOf, type ArenaNow } from "./time";

export type PerformancePeriod = "week" | "month";

/** Até quantos períodos para trás/frente o painel navega. */
export const PERFORMANCE_MIN_OFFSET = -24;
export const PERFORMANCE_MAX_OFFSET = 6;
const TOP_CUSTOMERS = 5;

export type PerformanceTotals = {
  bookings: number;
  revenueCents: number;
  /** Faturamento dos jogos que já terminaram, menos os marcados como "não pagou / não veio" */
  realizedCents: number;
  /** Jogos que já terminaram marcados como "não pagou / não veio" */
  notRealized: number;
  notRealizedCents: number;
  bookedMinutes: number;
  occupancy: number | null;
  averageTicketCents: number | null;
  cancelled: number;
  cancellationRate: number | null;
};

export type VenuePerformance = {
  period: PerformancePeriod;
  offset: number;
  start: string;
  end: string;
  today: string;
  nowMinute: number;
  current: PerformanceTotals;
  previous: PerformanceTotals;
  /** Parte do faturamento estimada pelo preço/hora atual do campo */
  estimatedCents: number;
  withoutPrice: number;
  bySource: { link: number; panel: number; mensalista: number };
  byField: {
    id: string;
    name: string;
    bookings: number;
    bookedMinutes: number;
    revenueCents: number;
    occupancy: number | null;
  }[];
  daily: { date: string; bookings: number; revenueCents: number }[];
  /** Ocupação por dia da semana (seg..dom) × hora de abertura */
  heatmap: { hours: number[]; rows: { weekday: number; cells: (number | null)[] }[] };
  topCustomers: { name: string; bookings: number; revenueCents: number }[];
};

type FieldRow = {
  id: string;
  name: string;
  active: boolean;
  sortOrder: number;
  hourlyPriceCents: number | null;
};

type BookingRow = {
  fieldId: string;
  date: string;
  startMinute: number;
  endMinute: number;
  status: string;
  source: string;
  recurrence: string;
  seriesId: string | null;
  priceCents: number | null;
  notRealizedAt: Date | null;
  responsibleName: string;
  customerPhone: string;
};

type SeriesRow = {
  id: string;
  fieldId: string;
  weekday: number;
  startDate: string;
  endDate: string | null;
  startMinute: number;
  endMinute: number;
  priceCents: number | null;
  active: boolean;
  responsibleName: string;
  customerPhone: string;
};

type Occurrence = {
  fieldId: string;
  date: string;
  startMinute: number;
  endMinute: number;
  priceCents: number | null;
  estimated: boolean;
  origin: "link" | "panel" | "mensalista";
  customerName: string;
  customerPhone: string;
  notRealized: boolean;
};

const iso = (d: Date) => format(d, "yyyy-MM-dd");

export function performanceRange(period: PerformancePeriod, today: string, offset = 0) {
  const d = parseISO(today);
  if (period === "week") {
    const start = addWeeks(startOfWeek(d, { weekStartsOn: 1 }), offset);
    return {
      start: iso(start),
      end: iso(endOfWeek(start, { weekStartsOn: 1 })),
      prevStart: iso(addWeeks(start, -1)),
      prevEnd: iso(endOfWeek(addWeeks(start, -1), { weekStartsOn: 1 })),
    };
  }
  const start = addMonths(startOfMonth(d), offset);
  const prev = addMonths(start, -1);
  return {
    start: iso(start),
    end: iso(endOfMonth(start)),
    prevStart: iso(prev),
    prevEnd: iso(endOfMonth(prev)),
  };
}

function datesBetween(start: string, end: string): string[] {
  const out: string[] = [];
  for (let d = start; d <= end; d = addDaysISO(d, 1)) out.push(d);
  return out;
}

/** Mensalista vale na data? Mesma regra da materialização na Agenda. */
function seriesRunsOn(s: SeriesRow, date: string): boolean {
  if (date < s.startDate || weekdayOf(date) !== s.weekday) return false;
  // Encerrar grava endDate e cancela as marcações a partir dele.
  if (!s.active) return !!s.endDate && date < s.endDate;
  return !s.endDate || date <= s.endDate;
}

/**
 * Marcações confirmadas do período + mensalistas que ainda não viraram marcação
 * (a Agenda só cria a marcação quando o dia é aberto).
 */
export function collectOccurrences(
  fields: FieldRow[],
  bookings: BookingRow[],
  series: SeriesRow[],
  start: string,
  end: string,
) {
  const fieldById = new Map(fields.map((f) => [f.id, f]));
  const seriesById = new Map(series.map((s) => [s.id, s]));
  const estimate = (fieldId: string, minutes: number) =>
    priceForDuration(fieldById.get(fieldId)?.hourlyPriceCents ?? null, minutes);

  const occurrences: Occurrence[] = [];
  const materialized = new Set<string>();
  const confirmedBySlot = new Map<string, BookingRow[]>();
  let cancelled = 0;

  for (const b of bookings) {
    if (b.date < start || b.date > end) continue;
    if (b.seriesId) materialized.add(`${b.seriesId}|${b.date}`);
    if (b.status === "cancelled") {
      cancelled++;
      continue;
    }
    if (b.status !== "confirmed") continue;

    const key = `${b.fieldId}|${b.date}`;
    confirmedBySlot.set(key, [...(confirmedBySlot.get(key) ?? []), b]);

    const minutes = b.endMinute - b.startMinute;
    const known =
      b.priceCents ?? (b.seriesId ? seriesById.get(b.seriesId)?.priceCents : null) ?? null;
    const estimated = known === null ? estimate(b.fieldId, minutes) : null;
    occurrences.push({
      fieldId: b.fieldId,
      date: b.date,
      startMinute: b.startMinute,
      endMinute: b.endMinute,
      priceCents: known ?? estimated,
      estimated: known === null && estimated !== null,
      origin: b.source === "public" ? "link" : b.recurrence === "weekly" ? "mensalista" : "panel",
      customerName: b.responsibleName,
      customerPhone: b.customerPhone,
      notRealized: b.notRealizedAt !== null,
    });
  }

  for (const date of datesBetween(start, end)) {
    for (const s of series) {
      if (!seriesRunsOn(s, date)) continue;
      if (!fieldById.get(s.fieldId)?.active) continue;
      if (materialized.has(`${s.id}|${date}`)) continue;
      const taken = (confirmedBySlot.get(`${s.fieldId}|${date}`) ?? []).some((b) =>
        rangesOverlap(s.startMinute, s.endMinute, b.startMinute, b.endMinute),
      );
      if (taken) continue;

      const estimated =
        s.priceCents === null ? estimate(s.fieldId, s.endMinute - s.startMinute) : null;
      occurrences.push({
        fieldId: s.fieldId,
        date,
        startMinute: s.startMinute,
        endMinute: s.endMinute,
        priceCents: s.priceCents ?? estimated,
        estimated: s.priceCents === null && estimated !== null,
        origin: "mensalista",
        customerName: s.responsibleName,
        customerPhone: s.customerPhone,
        notRealized: false,
      });
    }
  }

  return { occurrences, cancelled };
}

const minutesOf = (o: Occurrence) => o.endMinute - o.startMinute;
const sumBy = <T>(list: T[], fn: (item: T) => number) => list.reduce((n, x) => n + fn(x), 0);

function totals(
  occurrences: Occurrence[],
  cancelled: number,
  activeIds: Set<string>,
  openMinutesPerField: number,
  now: ArenaNow,
): PerformanceTotals {
  const priced = occurrences.filter((o) => o.priceCents !== null);
  const revenueCents = sumBy(priced, (o) => o.priceCents ?? 0);
  const ended = occurrences.filter((o) => hasEnded(o.date, o.endMinute, now));
  const missed = ended.filter((o) => o.notRealized);
  const totalOpen = openMinutesPerField * activeIds.size;
  const bookedActive = sumBy(
    occurrences.filter((o) => activeIds.has(o.fieldId)),
    minutesOf,
  );
  const attempted = occurrences.length + cancelled;
  return {
    bookings: occurrences.length,
    revenueCents,
    realizedCents: sumBy(
      ended.filter((o) => !o.notRealized),
      (o) => o.priceCents ?? 0,
    ),
    notRealized: missed.length,
    notRealizedCents: sumBy(missed, (o) => o.priceCents ?? 0),
    bookedMinutes: sumBy(occurrences, minutesOf),
    occupancy: totalOpen > 0 ? Math.min(1, bookedActive / totalOpen) : null,
    averageTicketCents: priced.length > 0 ? Math.round(revenueCents / priced.length) : null,
    cancelled,
    cancellationRate: attempted > 0 ? cancelled / attempted : null,
  };
}

/**
 * Cliente = telefone + nome. Só o telefone não basta: há arenas que usam o mesmo
 * número de preenchimento para clientes diferentes.
 */
function customerKey(o: Occurrence): string {
  const digits = o.customerPhone.replace(/\D/g, "");
  const name = o.customerName
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .trim()
    .toLowerCase()
    .replace(/\s+/g, " ");
  return `${digits}|${name}`;
}

export function buildPerformance(input: {
  period: PerformancePeriod;
  offset: number;
  now: ArenaNow;
  openHour: number;
  closeHour: number;
  fields: FieldRow[];
  bookings: BookingRow[];
  series: SeriesRow[];
}): VenuePerformance {
  const { period, offset, now, openHour, closeHour, fields, bookings, series } = input;
  const today = now.date;
  const range = performanceRange(period, today, offset);
  const current = collectOccurrences(fields, bookings, series, range.start, range.end);
  const previous = collectOccurrences(fields, bookings, series, range.prevStart, range.prevEnd);

  const activeIds = new Set(fields.filter((f) => f.active).map((f) => f.id));
  const openHours = Math.max(0, closeHour - openHour);
  const daysOf = (start: string, end: string) =>
    differenceInCalendarDays(parseISO(end), parseISO(start)) + 1;
  const openPerField = openHours * 60 * daysOf(range.start, range.end);
  const prevOpenPerField = openHours * 60 * daysOf(range.prevStart, range.prevEnd);
  const occ = current.occurrences;

  const byField = [...fields]
    .sort((a, b) => a.sortOrder - b.sortOrder)
    .flatMap((f) => {
      const mine = occ.filter((o) => o.fieldId === f.id);
      if (!f.active && mine.length === 0) return [];
      const bookedMinutes = sumBy(mine, minutesOf);
      return [
        {
          id: f.id,
          name: f.name,
          bookings: mine.length,
          bookedMinutes,
          revenueCents: sumBy(mine, (o) => o.priceCents ?? 0),
          occupancy:
            f.active && openPerField > 0 ? Math.min(1, bookedMinutes / openPerField) : null,
        },
      ];
    });

  const dates = datesBetween(range.start, range.end);
  const daily = dates.map((date) => {
    const mine = occ.filter((o) => o.date === date);
    return {
      date,
      bookings: mine.length,
      revenueCents: sumBy(mine, (o) => o.priceCents ?? 0),
    };
  });

  const hours = Array.from({ length: openHours }, (_, i) => openHour + i);
  const weekdays = [1, 2, 3, 4, 5, 6, 0];
  const booked = new Map<string, number>();
  for (const o of occ) {
    if (!activeIds.has(o.fieldId)) continue;
    const wd = weekdayOf(o.date);
    for (const h of hours) {
      const overlap = Math.min(o.endMinute, (h + 1) * 60) - Math.max(o.startMinute, h * 60);
      if (overlap > 0) booked.set(`${wd}|${h}`, (booked.get(`${wd}|${h}`) ?? 0) + overlap);
    }
  }
  const heatmap = {
    hours,
    rows: weekdays.map((weekday) => {
      const daysWithWeekday = dates.filter((d) => weekdayOf(d) === weekday).length;
      const capacity = daysWithWeekday * activeIds.size * 60;
      return {
        weekday,
        cells: hours.map((h) =>
          capacity > 0 ? Math.min(1, (booked.get(`${weekday}|${h}`) ?? 0) / capacity) : null,
        ),
      };
    }),
  };

  const customers = new Map<string, { name: string; bookings: number; revenueCents: number }>();
  for (const o of occ) {
    const key = customerKey(o);
    const entry = customers.get(key) ?? {
      name: o.customerName.trim().replace(/\s+/g, " "),
      bookings: 0,
      revenueCents: 0,
    };
    entry.bookings++;
    entry.revenueCents += o.priceCents ?? 0;
    customers.set(key, entry);
  }
  const topCustomers = [...customers.values()]
    .filter((c) => c.bookings > 1)
    .sort((a, b) => b.bookings - a.bookings || b.revenueCents - a.revenueCents)
    .slice(0, TOP_CUSTOMERS);

  return {
    period,
    offset,
    start: range.start,
    end: range.end,
    today,
    nowMinute: now.minute,
    current: totals(occ, current.cancelled, activeIds, openPerField, now),
    previous: totals(previous.occurrences, previous.cancelled, activeIds, prevOpenPerField, now),
    estimatedCents: sumBy(
      occ.filter((o) => o.estimated),
      (o) => o.priceCents ?? 0,
    ),
    withoutPrice: occ.filter((o) => o.priceCents === null).length,
    bySource: {
      link: occ.filter((o) => o.origin === "link").length,
      panel: occ.filter((o) => o.origin === "panel").length,
      mensalista: occ.filter((o) => o.origin === "mensalista").length,
    },
    byField,
    daily,
    heatmap,
    topCustomers,
  };
}

export async function getVenuePerformance(
  venueId: string,
  period: PerformancePeriod,
  offset: number,
  now: ArenaNow,
) {
  const today = now.date;
  const venue = await prisma.venue.findUnique({
    where: { id: venueId },
    select: {
      openHour: true,
      closeHour: true,
      fields: {
        select: { id: true, name: true, active: true, sortOrder: true, hourlyPriceCents: true },
      },
    },
  });
  if (!venue) return null;

  const range = performanceRange(period, today, offset);
  const fieldIds = venue.fields.map((f) => f.id);
  const [bookings, series] = await Promise.all([
    prisma.booking.findMany({
      where: { fieldId: { in: fieldIds }, date: { gte: range.prevStart, lte: range.end } },
      select: {
        fieldId: true,
        date: true,
        startMinute: true,
        endMinute: true,
        status: true,
        source: true,
        recurrence: true,
        seriesId: true,
        priceCents: true,
        notRealizedAt: true,
        responsibleName: true,
        customerPhone: true,
      },
    }),
    prisma.weeklySeries.findMany({
      where: {
        fieldId: { in: fieldIds },
        startDate: { lte: range.end },
        OR: [{ endDate: null }, { endDate: { gte: range.prevStart } }],
      },
      select: {
        id: true,
        fieldId: true,
        weekday: true,
        startDate: true,
        endDate: true,
        startMinute: true,
        endMinute: true,
        priceCents: true,
        active: true,
        responsibleName: true,
        customerPhone: true,
      },
    }),
  ]);

  return buildPerformance({
    period,
    offset,
    now,
    openHour: venue.openHour,
    closeHour: venue.closeHour,
    fields: venue.fields,
    bookings,
    series,
  });
}
