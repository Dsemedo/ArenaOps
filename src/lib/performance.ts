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
import { fieldCategoryOf, normalizeFieldCategory, type FieldCategory } from "./field-category";
import { priceForDuration } from "./money";
import { addDaysISO, arenaDayStart, hasEnded, rangesOverlap, weekdayOf, type ArenaNow } from "./time";
import { closedMinutes, isClosed, type ClosureRule } from "./closures";
import { isVenueModuleEnabled } from "./venue-modules";
import { customerKeyOf, isDeletedCustomer } from "./customers";
import { hoursOnDate, venueWeekHours, weekHoursOf, type WeekHours } from "./venue-hours";
export type PerformancePeriod = "week" | "month";

/** Recorte do painel: arena toda, um campo ou uma modalidade. */
export type PerformanceScope = "all" | `campo:${string}` | `modalidade:${FieldCategory}`;

/** Até quantos períodos para trás/frente o painel navega. */
export const PERFORMANCE_MIN_OFFSET = -24;
export const PERFORMANCE_MAX_OFFSET = 6;
const TOP_CUSTOMERS = 5;

const HEATMAP_DAYS = 28;
const DAY_BANDS = [
  { label: "Manhã", from: 0, to: 12 },
  { label: "Tarde", from: 12, to: 18 },
  { label: "Noite", from: 18, to: 24 },
];

/** Sumido: jogou ao menos N vezes, o último jogo foi entre 14 e 60 dias atrás e não tem nada marcado. */
const LAPSED_MIN_GAMES = 3;
const LAPSED_FROM_DAYS = 14;
const LAPSED_TO_DAYS = 60;
const LAPSED_LOOKBACK_DAYS = 180;
const LAPSED_LOOKAHEAD_DAYS = 90;
const LAPSED_MAX = 5;

export type LapsedCustomer = {
  name: string;
  phone: string;
  games: number;
  revenueCents: number;
  lastDate: string;
};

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
  /** Mensalidades de turmas cobradas pela arena, pela data do pagamento; fora das reservas acima */
  classFeesCents: number;
  /** Entradas de day use recebidas no período; fora da locação por hora */
  dayUseCents: number;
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
  previousStart: string;
  previousEnd: string;
  /** Hoje está dentro do período */
  ongoing: boolean;
  /**
   * Período em andamento com ao menos um dia completo: os dias que já terminaram
   * (início até ontem) contra o mesmo número de dias do início do período anterior.
   */
  toDate: {
    current: PerformanceTotals;
    previous: PerformanceTotals;
    currentEnd: string;
    previousEnd: string;
  } | null;
  /** Parte do faturamento estimada pelo preço/hora atual do campo */
  estimatedCents: number;
  withoutPrice: number;
  bySource: { link: number; panel: number; mensalista: number; evento: number };
  bySourceRevenueCents: { link: number; panel: number; mensalista: number; evento: number };
  /** Mensalistas diferentes com jogo no período */
  mensalistas: number;
  byField: {
    id: string;
    name: string;
    /** Desativado só aparece enquanto tiver marcação no período */
    active: boolean;
    bookings: number;
    bookedMinutes: number;
    revenueCents: number;
    occupancy: number | null;
  }[];
  daily: { date: string; bookings: number; revenueCents: number }[];
  /**
   * Ocupação por dia da semana (seg..dom) × hora e × faixa do dia, nas 4 semanas que
   * terminam no fim do período (ou ontem, se ele ainda não acabou).
   */
  heatmap: {
    start: string;
    end: string;
    hours: number[];
    bands: { label: string; from: number; to: number }[];
    rows: { weekday: number; cells: (number | null)[]; bands: (number | null)[] }[];
  };
  topCustomers: { name: string; bookings: number; revenueCents: number }[];
  /** Só no período atual: clientes frequentes que pararam de jogar (sempre da arena toda) */
  lapsedCustomers: LapsedCustomer[];
  scope: PerformanceScope;
  /**
   * Comandas fechadas de reservas/eventos do período, separado do faturamento dos espaços.
   * null = módulo desligado ou recorte por campo (consumo é da arena toda).
   */
  consumo: {
    totalCents: number;
    comandas: number;
    topItems: { name: string; quantity: number; totalCents: number }[];
  } | null;
  /** Mensalidades recebidas no período. null = arena sem turma cobrada pela arena no recorte. */
  classFees: { totalCents: number; payments: number } | null;
  /** Campos ativos da arena, para o seletor de recorte */
  fieldOptions: { id: string; name: string; category: FieldCategory }[];
};

type FieldRow = {
  id: string;
  name: string;
  active: boolean;
  sortOrder: number;
  category: string;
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
  eventId?: string | null;
  priceCents: number | null;
  notRealizedAt: Date | null;
  responsibleName: string;
  customerPhone: string;
  /** Aula de turma cobrada pela arena: ocupa o espaço, mas o faturamento vem das mensalidades */
  venueClass?: boolean;
};

/** Pagamento de mensalidade (não desfeito) de turma cobrada pela arena. */
export type ClassFeeRow = {
  paidOn: string;
  amountCents: number;
  fieldId: string;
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
  origin: "link" | "panel" | "mensalista" | "evento";
  seriesId: string | null;
  customerName: string;
  customerPhone: string;
  notRealized: boolean;
  /**
   * Conta como reserva (quantidade e valor). O evento ocupa vários espaços, mas só a marcação
   * principal conta; as outras entram só no tempo ocupado.
   */
  counted: boolean;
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

/**
 * Corte do período anterior com o mesmo número de dias completos (início até ontem).
 * Se o anterior for mais curto (mês de 30 contra 31), vale ele inteiro.
 */
function previousDayCut(range: { prevStart: string; prevEnd: string }, elapsedDays: number): ArenaNow {
  const date = addDaysISO(range.prevStart, elapsedDays);
  return { date: date > range.prevEnd ? addDaysISO(range.prevEnd, 1) : date, minute: 0 };
}

/** 4 semanas que terminam no fim do período, ou ontem se o período ainda não acabou. */
export function heatmapWindow(end: string, today: string) {
  const last = end < today ? end : addDaysISO(today, -1);
  return { start: addDaysISO(last, -(HEATMAP_DAYS - 1)), end: last };
}

function datesBetween(start: string, end: string): string[] {
  const out: string[] = [];
  for (let d = start; d <= end; d = addDaysISO(d, 1)) out.push(d);
  return out;
}

/** Mensalista vale na data? Mesma regra da materialização na Agenda. */
export function seriesRunsOn(
  s: Pick<SeriesRow, "startDate" | "endDate" | "weekday" | "active">,
  date: string,
): boolean {
  if (date < s.startDate || weekdayOf(date) !== s.weekday) return false;
  // Encerrar grava endDate e cancela as marcações a partir dele.
  if (!s.active) return !!s.endDate && date < s.endDate;
  return !s.endDate || date <= s.endDate;
}

/**
 * Marcações confirmadas do período + mensalistas que ainda não viraram marcação
 * (a Agenda só cria a marcação quando o dia é aberto). Com `until`, só entra o que
 * já terminou até aquele momento.
 */
export function collectOccurrences(
  fields: FieldRow[],
  bookings: BookingRow[],
  series: SeriesRow[],
  start: string,
  end: string,
  until?: ArenaNow,
  closures: ClosureRule[] = [],
) {
  const fieldById = new Map(fields.map((f) => [f.id, f]));
  const seriesById = new Map(series.map((s) => [s.id, s]));
  const estimate = (fieldId: string, minutes: number) =>
    priceForDuration(fieldById.get(fieldId)?.hourlyPriceCents ?? null, minutes);

  const occurrences: Occurrence[] = [];
  const materialized = new Set<string>();
  const confirmedBySlot = new Map<string, BookingRow[]>();
  const cancelledEvents = new Set<string>();
  let cancelled = 0;

  // Marcação principal de cada evento: a primeira pelo campo (as outras só ocupam tempo).
  const primaryOfEvent = new Map<string, BookingRow>();
  for (const b of bookings) {
    if (!b.eventId || b.status !== "confirmed") continue;
    const current = primaryOfEvent.get(b.eventId);
    if (!current || b.fieldId < current.fieldId) primaryOfEvent.set(b.eventId, b);
  }

  for (const b of bookings) {
    if (b.date < start || b.date > end) continue;
    if (b.seriesId) materialized.add(`${b.seriesId}|${b.date}`);
    const inWindow = !until || hasEnded(b.date, b.endMinute, until);
    if (b.status === "cancelled") {
      // Evento cancelado conta uma vez, mesmo ocupando vários espaços.
      if (inWindow && !(b.eventId && cancelledEvents.has(b.eventId))) cancelled++;
      if (b.eventId) cancelledEvents.add(b.eventId);
      continue;
    }
    if (b.status !== "confirmed") continue;

    const key = `${b.fieldId}|${b.date}`;
    confirmedBySlot.set(key, [...(confirmedBySlot.get(key) ?? []), b]);
    if (!inWindow) continue;

    const minutes = b.endMinute - b.startMinute;
    const isDayUse = b.recurrence === "dayuse";
    const known = b.venueClass || isDayUse
      ? null
      : (b.priceCents ?? (b.seriesId ? seriesById.get(b.seriesId)?.priceCents : null) ?? null);
    // Evento sem valor fica "a combinar": não estima pelo preço/hora do espaço.
    // Day use ocupa a quadra, mas o dinheiro entra pela lista de quem pagou.
    const estimated =
      known === null && !b.eventId && !b.venueClass && !isDayUse ? estimate(b.fieldId, minutes) : null;
    occurrences.push({
      fieldId: b.fieldId,
      date: b.date,
      startMinute: b.startMinute,
      endMinute: b.endMinute,
      priceCents: known ?? estimated,
      estimated: known === null && estimated !== null,
      origin: b.eventId
        ? "evento"
        : b.source === "public"
          ? "link"
          : b.recurrence === "weekly"
            ? "mensalista"
            : "panel",
      seriesId: b.seriesId,
      customerName: b.responsibleName,
      customerPhone: b.customerPhone,
      notRealized: b.notRealizedAt !== null,
      counted: !b.venueClass && !isDayUse && (!b.eventId || primaryOfEvent.get(b.eventId) === b),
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
      // Agenda fechada nesse dia: o mensalista não entra (a Agenda também não cria a marcação).
      if (isClosed(closures, s.fieldId, date, s.startMinute, s.endMinute)) continue;
      if (until && !hasEnded(date, s.endMinute, until)) continue;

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
        seriesId: s.id,
        customerName: s.responsibleName,
        customerPhone: s.customerPhone,
        notRealized: false,
        counted: true,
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
  totalOpen: number,
  now: ArenaNow,
  classFeesCents: number,
  dayUseCents = 0,
): PerformanceTotals {
  const counted = occurrences.filter((o) => o.counted);
  const priced = counted.filter((o) => o.priceCents !== null);
  const revenueCents = sumBy(priced, (o) => o.priceCents ?? 0);
  const ended = counted.filter((o) => hasEnded(o.date, o.endMinute, now));
  const missed = ended.filter((o) => o.notRealized);
  const bookedActive = sumBy(
    occurrences.filter((o) => activeIds.has(o.fieldId)),
    minutesOf,
  );
  const attempted = counted.length + cancelled;
  return {
    bookings: counted.length,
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
    classFeesCents,
    dayUseCents,
  };
}

/** Mensalidades pagas entre `start` e `end`; com `before`, só as pagas antes desse dia (dias completos). */
function classFeesIn(fees: ClassFeeRow[], start: string, end: string, before?: string) {
  return sumBy(
    fees.filter((f) => f.paidOn >= start && f.paidOn <= end && (!before || f.paidOn < before)),
    (f) => f.amountCents,
  );
}

function dayUseIn(rows: { date: string; amountCents: number }[], start: string, end: string, before?: string) {
  return sumBy(
    rows.filter((f) => f.date >= start && f.date <= end && (!before || f.date < before)),
    (f) => f.amountCents,
  );
}

function customerKey(o: Occurrence): string {
  return customerKeyOf(o.customerPhone, o.customerName);
}

export function lapsedCustomers(
  fields: FieldRow[],
  bookings: BookingRow[],
  series: SeriesRow[],
  now: ArenaNow,
): LapsedCustomer[] {
  const { occurrences } = collectOccurrences(
    fields,
    bookings,
    series,
    addDaysISO(now.date, -LAPSED_LOOKBACK_DAYS),
    addDaysISO(now.date, LAPSED_LOOKAHEAD_DAYS),
  );
  const customers = new Map<string, LapsedCustomer & { upcoming: boolean }>();
  for (const o of occurrences) {
    if (!o.counted || isDeletedCustomer(o.customerName, o.customerPhone)) continue;
    const key = customerKey(o);
    const entry = customers.get(key) ?? {
      name: o.customerName.trim().replace(/\s+/g, " "),
      phone: o.customerPhone,
      games: 0,
      revenueCents: 0,
      lastDate: "",
      upcoming: false,
    };
    customers.set(key, entry);
    if (!hasEnded(o.date, o.endMinute, now)) {
      entry.upcoming = true;
      continue;
    }
    if (o.notRealized) continue;
    entry.games++;
    entry.revenueCents += o.priceCents ?? 0;
    if (o.date > entry.lastDate) entry.lastDate = o.date;
  }
  const oldest = addDaysISO(now.date, -LAPSED_TO_DAYS);
  const newest = addDaysISO(now.date, -LAPSED_FROM_DAYS);
  return [...customers.values()]
    .filter(
      (c) =>
        !c.upcoming && c.games >= LAPSED_MIN_GAMES && c.lastDate >= oldest && c.lastDate <= newest,
    )
    .sort((a, b) => b.revenueCents - a.revenueCents || b.games - a.games)
    .slice(0, LAPSED_MAX)
    .map(({ name, phone, games, revenueCents, lastDate }) => ({ name, phone, games, revenueCents, lastDate }));
}

export function buildPerformance(input: {
  period: PerformancePeriod;
  offset: number;
  now: ArenaNow;
  openHour: number;
  closeHour: number;
  /** Horário por dia da semana; sem ele, todos os dias usam openHour/closeHour */
  weekHours?: WeekHours;
  fields: FieldRow[];
  bookings: BookingRow[];
  series: SeriesRow[];
  closures?: ClosureRule[];
  /** Mensalidades das turmas cobradas pela arena no recorte; sem isso, o painel não mostra mensalidades */
  classFees?: ClassFeeRow[];
  /** Entradas de day use no recorte da arena toda */
  dayUse?: { date: string; amountCents: number }[];
}): VenuePerformance {
  const { period, offset, now, openHour, closeHour, fields, bookings, series } = input;
  const closures = input.closures ?? [];
  const fees = input.classFees ?? [];
  const dayUse = input.dayUse ?? [];
  const today = now.date;
  const range = performanceRange(period, today, offset);
  const collect = (start: string, end: string, until?: ArenaNow) =>
    collectOccurrences(fields, bookings, series, start, end, until, closures);
  const current = collect(range.start, range.end);
  const previous = collect(range.prevStart, range.prevEnd);

  const activeIds = new Set(fields.filter((f) => f.active).map((f) => f.id));
  const openHours = Math.max(0, closeHour - openHour);
  const week = input.weekHours ?? weekHoursOf(null, openHour, closeHour);
  /** Minutos abertos dos espaços no período (horário de cada dia), descontando a agenda fechada. */
  const openMinutes = (fieldIds: Iterable<string>, start: string, end: string) => {
    const dates = datesBetween(start, end);
    let total = 0;
    for (const fieldId of fieldIds) {
      for (const d of dates) {
        const day = hoursOnDate(week, d);
        if (!day) continue;
        const openM = day.open * 60;
        const closeM = day.close * 60;
        total += closeM - openM - closedMinutes(closures, fieldId, d, openM, closeM);
      }
    }
    return Math.max(0, total);
  };
  const occ = current.occurrences;
  /** Só o que conta como reserva (quantidade, valor, clientes, origem). */
  const counted = occ.filter((o) => o.counted);

  const ongoing = range.start <= today && today <= range.end;
  // Comparações do período em andamento usam só dias completos: corte à meia-noite de hoje.
  const dayCut: ArenaNow = { date: today, minute: 0 };
  const elapsedDays = ongoing ? differenceInCalendarDays(parseISO(today), parseISO(range.start)) : 0;
  const prevNow = ongoing ? previousDayCut(range, elapsedDays) : undefined;
  let toDate: VenuePerformance["toDate"] = null;
  if (prevNow && elapsedDays > 0) {
    const cur = collect(range.start, range.end, dayCut);
    const prev = collect(range.prevStart, range.prevEnd, prevNow);
    const currentEnd = addDaysISO(today, -1);
    const previousEnd = addDaysISO(prevNow.date, -1);
    toDate = {
      current: totals(
        cur.occurrences,
        cur.cancelled,
        activeIds,
        openMinutes(activeIds, range.start, currentEnd),
        dayCut,
        classFeesIn(fees, range.start, range.end, dayCut.date),
        dayUseIn(dayUse, range.start, range.end, dayCut.date),
      ),
      previous: totals(
        prev.occurrences,
        prev.cancelled,
        activeIds,
        openMinutes(activeIds, range.prevStart, previousEnd),
        prevNow,
        classFeesIn(fees, range.prevStart, range.prevEnd, prevNow.date),
        dayUseIn(dayUse, range.prevStart, range.prevEnd, prevNow.date),
      ),
      currentEnd,
      previousEnd,
    };
  }

  const byField = [...fields]
    .sort((a, b) => a.sortOrder - b.sortOrder)
    .flatMap((f) => {
      const mine = occ.filter((o) => o.fieldId === f.id);
      if (!f.active && mine.length === 0) return [];
      const bookedMinutes = sumBy(mine, minutesOf);
      const mineCounted = mine.filter((o) => o.counted);
      const fieldOpen = f.active ? openMinutes([f.id], range.start, range.end) : 0;
      return [
        {
          id: f.id,
          name: f.name,
          active: f.active,
          bookings: mineCounted.length,
          bookedMinutes,
          revenueCents: sumBy(mineCounted, (o) => o.priceCents ?? 0),
          occupancy: f.active && fieldOpen > 0 ? Math.min(1, bookedMinutes / fieldOpen) : null,
        },
      ];
    });

  const dates = datesBetween(range.start, range.end);
  const daily = dates.map((date) => {
    const mine = counted.filter((o) => o.date === date);
    return {
      date,
      bookings: mine.length,
      revenueCents: sumBy(mine, (o) => o.priceCents ?? 0) + classFeesIn(fees, date, date) + dayUseIn(dayUse, date, date),
    };
  });

  const heatRange = heatmapWindow(range.end, today);
  const heatDates = datesBetween(heatRange.start, heatRange.end);
  const heatOcc = collect(heatRange.start, heatRange.end).occurrences;
  const hours = Array.from({ length: openHours }, (_, i) => openHour + i);
  const bands = DAY_BANDS.map((b) => ({
    label: b.label,
    from: Math.max(b.from, openHour),
    to: Math.min(b.to, closeHour),
  })).filter((b) => b.to > b.from);
  const weekdays = [1, 2, 3, 4, 5, 6, 0];
  const booked = new Map<string, number>();
  for (const o of heatOcc) {
    if (!activeIds.has(o.fieldId)) continue;
    const wd = weekdayOf(o.date);
    for (const h of hours) {
      const overlap = Math.min(o.endMinute, (h + 1) * 60) - Math.max(o.startMinute, h * 60);
      if (overlap > 0) booked.set(`${wd}|${h}`, (booked.get(`${wd}|${h}`) ?? 0) + overlap);
    }
  }
  const heatmap = {
    start: heatRange.start,
    end: heatRange.end,
    hours,
    bands,
    rows: weekdays.map((weekday) => {
      const days = heatDates.filter((d) => weekdayOf(d) === weekday);
      const dayHours = week[weekday];
      const capacityAt = (h: number) => {
        // Hora em que a arena não abre nesse dia da semana fica vazia no mapa.
        if (!dayHours || h < dayHours.open || h >= dayHours.close) return 0;
        let total = 0;
        for (const fieldId of activeIds) {
          for (const d of days) total += 60 - closedMinutes(closures, fieldId, d, h * 60, (h + 1) * 60);
        }
        return total;
      };
      const bookedAt = (h: number) => booked.get(`${weekday}|${h}`) ?? 0;
      return {
        weekday,
        cells: hours.map((h) => {
          const capacity = capacityAt(h);
          return capacity > 0 ? Math.min(1, bookedAt(h) / capacity) : null;
        }),
        bands: bands.map((b) => {
          const bandHours = hours.filter((h) => h >= b.from && h < b.to);
          const bandCapacity = sumBy(bandHours, capacityAt);
          return bandCapacity > 0 ? Math.min(1, sumBy(bandHours, bookedAt) / bandCapacity) : null;
        }),
      };
    }),
  };

  const customers = new Map<string, { name: string; bookings: number; revenueCents: number }>();
  for (const o of counted) {
    if (isDeletedCustomer(o.customerName, o.customerPhone)) continue;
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
    current: totals(
      occ,
      current.cancelled,
      activeIds,
      openMinutes(activeIds, range.start, range.end),
      now,
      classFeesIn(fees, range.start, range.end),
      dayUseIn(dayUse, range.start, range.end),
    ),
    previous: totals(
      previous.occurrences,
      previous.cancelled,
      activeIds,
      openMinutes(activeIds, range.prevStart, range.prevEnd),
      now,
      classFeesIn(fees, range.prevStart, range.prevEnd),
      dayUseIn(dayUse, range.prevStart, range.prevEnd),
    ),
    previousStart: range.prevStart,
    previousEnd: range.prevEnd,
    ongoing,
    toDate,
    estimatedCents: sumBy(
      counted.filter((o) => o.estimated),
      (o) => o.priceCents ?? 0,
    ),
    withoutPrice: counted.filter((o) => o.priceCents === null).length,
    bySource: {
      link: counted.filter((o) => o.origin === "link").length,
      panel: counted.filter((o) => o.origin === "panel").length,
      mensalista: counted.filter((o) => o.origin === "mensalista").length,
      evento: counted.filter((o) => o.origin === "evento").length,
    },
    bySourceRevenueCents: {
      link: sumBy(counted.filter((o) => o.origin === "link"), (o) => o.priceCents ?? 0),
      panel: sumBy(counted.filter((o) => o.origin === "panel"), (o) => o.priceCents ?? 0),
      mensalista: sumBy(counted.filter((o) => o.origin === "mensalista"), (o) => o.priceCents ?? 0),
      evento: sumBy(counted.filter((o) => o.origin === "evento"), (o) => o.priceCents ?? 0),
    },
    mensalistas: new Set(
      occ.flatMap((o) => (o.origin === "mensalista" && o.seriesId ? [o.seriesId] : [])),
    ).size,
    byField,
    daily,
    heatmap,
    topCustomers,
    lapsedCustomers: [],
    scope: "all",
    consumo: null,
    classFees: input.classFees ? classFeesSummary(fees, range.start, range.end) : null,
    fieldOptions: [],
  };
}

function classFeesSummary(fees: ClassFeeRow[], start: string, end: string) {
  const inRange = fees.filter((f) => f.paidOn >= start && f.paidOn <= end);
  return { totalCents: sumBy(inRange, (f) => f.amountCents), payments: inRange.length };
}

const TOP_CONSUMO_ITEMS = 5;

/** Comandas fechadas cuja reserva (ou evento) cai no período; avulsa conta pelo dia em que fechou. */
async function consumoInRange(venueId: string, start: string, end: string) {
  const comandas = await prisma.comanda.findMany({
    where: {
      venueId,
      status: "closed",
      OR: [
        { booking: { date: { gte: start, lte: end } } },
        { event: { date: { gte: start, lte: end } } },
        {
          bookingId: null,
          eventId: null,
          customerName: { not: null },
          closedAt: { gte: arenaDayStart(start), lt: arenaDayStart(addDaysISO(end, 1)) },
        },
      ],
    },
    select: { items: { select: { name: true, unitPriceCents: true, quantity: true } } },
  });
  const byItem = new Map<string, { name: string; quantity: number; totalCents: number }>();
  let totalCents = 0;
  for (const c of comandas) {
    for (const line of c.items) {
      const cents = line.unitPriceCents * line.quantity;
      totalCents += cents;
      const entry = byItem.get(line.name) ?? { name: line.name, quantity: 0, totalCents: 0 };
      entry.quantity += line.quantity;
      entry.totalCents += cents;
      byItem.set(line.name, entry);
    }
  }
  return {
    totalCents,
    comandas: comandas.length,
    topItems: [...byItem.values()]
      .sort((a, b) => b.quantity - a.quantity || b.totalCents - a.totalCents)
      .slice(0, TOP_CONSUMO_ITEMS),
  };
}

/** Só valida o formato; se o campo é da arena, quem confere é `fieldsInScope`. */
export function parsePerformanceScope(value: unknown): PerformanceScope | null {
  if (value === undefined || value === "all") return "all";
  if (typeof value !== "string" || value.length > 100) return null;
  if (value.startsWith("campo:") && value.length > "campo:".length) return value as PerformanceScope;
  if (value.startsWith("modalidade:") && normalizeFieldCategory(value.slice("modalidade:".length))) {
    return value as PerformanceScope;
  }
  return null;
}

/** Campos da arena dentro do recorte; null se o recorte não bate com nenhum deles. */
function fieldsInScope(fields: FieldRow[], scope: PerformanceScope): FieldRow[] | null {
  if (scope === "all") return fields;
  const picked = scope.startsWith("campo:")
    ? fields.filter((f) => f.id === scope.slice("campo:".length))
    : fields.filter((f) => fieldCategoryOf(f.category) === scope.slice("modalidade:".length));
  return picked.length > 0 ? picked : null;
}

export async function getVenuePerformance(
  venueId: string,
  period: PerformancePeriod,
  offset: number,
  now: ArenaNow,
  scope: PerformanceScope = "all",
) {
  const today = now.date;
  const venue = await prisma.venue.findUnique({
    where: { id: venueId },
    select: {
      openHour: true,
      closeHour: true,
      weekHours: true,
      fields: {
        select: {
          id: true,
          name: true,
          active: true,
          sortOrder: true,
          category: true,
          hourlyPriceCents: true,
        },
      },
    },
  });
  if (!venue) return { ok: false as const, error: "Arena não encontrada" };
  const scopedFields = fieldsInScope(venue.fields, scope);
  if (!scopedFields) return { ok: false as const, error: "Campo não encontrado" };

  const range = performanceRange(period, today, offset);
  const heatRange = heatmapWindow(range.end, today);
  // Clientes sumidos só fazem sentido olhando para hoje: busca o histórico só no período atual.
  const withLapsed = offset === 0;
  const candidatesFrom = [range.prevStart, heatRange.start];
  const candidatesTo = [range.end];
  if (withLapsed) {
    candidatesFrom.push(addDaysISO(today, -LAPSED_LOOKBACK_DAYS));
    candidatesTo.push(addDaysISO(today, LAPSED_LOOKAHEAD_DAYS));
  }
  const from = candidatesFrom.sort()[0];
  const to = candidatesTo.sort().at(-1) ?? range.end;
  const fieldIds = venue.fields.map((f) => f.id);
  const withClassFees = await isVenueModuleEnabled(venueId, "turmas");
  const [bookingRows, series, closures, feeRows, venueClasses, dayUseRows] = await Promise.all([
    prisma.booking.findMany({
      where: { fieldId: { in: fieldIds }, date: { gte: from, lte: to } },
      select: {
        fieldId: true,
        date: true,
        startMinute: true,
        endMinute: true,
        status: true,
        source: true,
        recurrence: true,
        seriesId: true,
        eventId: true,
        priceCents: true,
        notRealizedAt: true,
        responsibleName: true,
        customerPhone: true,
        classGroup: { select: { billing: true } },
      },
    }),
    prisma.weeklySeries.findMany({
      where: {
        fieldId: { in: fieldIds },
        startDate: { lte: to },
        OR: [{ endDate: null }, { endDate: { gte: from } }],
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
    prisma.venueClosure.findMany({
      where: { venueId, startDate: { lte: to }, endDate: { gte: from } },
      select: { startDate: true, endDate: true, startMinute: true, endMinute: true, fieldIds: true },
    }),
    withClassFees
      ? prisma.classPayment.findMany({
          where: { venueId, voidedAt: null, paidOn: { gte: range.prevStart, lte: range.end } },
          select: {
            paidOn: true,
            amountCents: true,
            student: { select: { class: { select: { fieldId: true } } } },
          },
        })
      : Promise.resolve([]),
    withClassFees
      ? prisma.classGroup.findMany({ where: { venueId, billing: "venue" }, select: { fieldId: true } })
      : Promise.resolve([]),
    scope === "all"
      ? prisma.dayUseCheckIn.findMany({
          where: {
            venueId,
            voidedAt: null,
            OR: [{ paymentMethod: null }, { paymentMethod: { not: "unpaid" } }],
            date: { gte: range.prevStart, lte: range.end },
          },
          select: { date: true, amountCents: true },
        })
      : Promise.resolve([]),
  ]);

  const bookings = bookingRows.map(({ classGroup, ...b }) => ({ ...b, venueClass: classGroup?.billing === "venue" }));
  const scopedIds = new Set(scopedFields.map((f) => f.id));
  const classFees: ClassFeeRow[] = feeRows
    .map((p) => ({
      paidOn: p.paidOn,
      amountCents: p.amountCents,
      fieldId: p.student.class.fieldId,
    }))
    .filter((f) => scopedIds.has(f.fieldId));
  const hasVenueClasses = venueClasses.some((c) => scopedIds.has(c.fieldId));
  const performance = buildPerformance({
    period,
    offset,
    now,
    openHour: venue.openHour,
    closeHour: venue.closeHour,
    weekHours: venueWeekHours(venue),
    fields: scopedFields,
    bookings: bookings.filter((b) => scopedIds.has(b.fieldId)),
    series: series.filter((s) => scopedIds.has(s.fieldId)),
    closures,
    classFees: hasVenueClasses || classFees.length > 0 ? classFees : undefined,
    dayUse: dayUseRows,
  });
  // Sumido é cliente da arena: quem só trocou de campo não sumiu.
  if (withLapsed) performance.lapsedCustomers = lapsedCustomers(venue.fields, bookings, series, now);
  performance.scope = scope;
  if (scope === "all" && (await isVenueModuleEnabled(venueId, "comandas"))) {
    performance.consumo = await consumoInRange(venueId, range.start, range.end);
  }
  performance.fieldOptions = venue.fields
    .filter((f) => f.active)
    .sort((a, b) => a.sortOrder - b.sortOrder)
    .map((f) => ({ id: f.id, name: f.name, category: fieldCategoryOf(f.category) }));
  return { ok: true as const, data: performance };
}
