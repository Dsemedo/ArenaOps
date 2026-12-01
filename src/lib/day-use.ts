import type { Prisma } from "@prisma/client";
import { prisma } from "./db";
import { createBookingAtomic, SlotError } from "./bookings";
import { SAND_SPORT_LABEL, normalizeSandSport } from "./ball-rental";
import { addDaysISO, formatShortDate, minuteToTime, nowInArenaTimeZone, rangesOverlap, weekdayOf } from "./time";
import { classHoursError, venueWeekHours, type WeekHours } from "./venue-hours";

/** Até onde olhar reservas avulsas ao gravar um período. */
const HORIZON_DAYS = 56;
const MAX_LISTED = 6;
const WEEKDAY_SHORT = ["Dom", "Seg", "Ter", "Qua", "Qui", "Sex", "Sáb"];
const WEEKDAY_EVERY = ["todo domingo", "toda segunda", "toda terça", "toda quarta", "toda quinta", "toda sexta", "todo sábado"];

export const DAY_USE_KINDS = [
  { id: "visitor", label: "Visitante" },
  { id: "student", label: "Aluno" },
  { id: "courtesy", label: "Cortesia" },
  { id: "pass", label: "Gympass / Wellhub / TotalPass" },
] as const;

export type DayUseKind = (typeof DAY_USE_KINDS)[number]["id"];

export const DAY_USE_PRICE_MAX_CENTS = 500_000;

export function isDayUseKind(value: unknown): value is DayUseKind {
  return typeof value === "string" && DAY_USE_KINDS.some((k) => k.id === value);
}

export function dayUseKindLabel(kind: string): string {
  return DAY_USE_KINDS.find((k) => k.id === kind)?.label ?? kind;
}

/** Cortesia e passe não recebem dinheiro no caixa. */
export function dayUseKindReceives(kind: DayUseKind): boolean {
  return kind === "visitor" || kind === "student";
}

export function dayUseSportLabel(sport: string | null): string {
  const parsed = normalizeSandSport(sport);
  if (!parsed) return "Areia livre";
  return SAND_SPORT_LABEL[parsed];
}

type SessionWindow = {
  active: boolean;
  startDate: string;
  endDate: string | null;
  weekdays: number[];
};

/** Day use avulso (data única) tem startDate === endDate enquanto ativo. */
export function isSingleDateSession(session: { startDate: string; endDate: string | null }): boolean {
  return session.endDate !== null && session.startDate === session.endDate;
}

export function dayUseSingleDateLabel(dateISO: string): string {
  return `${WEEKDAY_SHORT[weekdayOf(dateISO)]}, ${formatShortDate(dateISO)}`;
}

function dayUseConflictWhenLabel(
  session: { startDate: string; endDate: string | null; weekdays: number[] },
  filterWeekdays?: number[],
): string {
  if (isSingleDateSession(session)) {
    return dayUseSingleDateLabel(session.startDate);
  }
  const days = filterWeekdays ? session.weekdays.filter((d) => filterWeekdays.includes(d)) : session.weekdays;
  return dayUseWeekdaysLabel(days);
}

/** O período ocupa este dia? Encerrar mantém até o endDate, incluso. */
export function dayUseRunsOn(session: SessionWindow, dateISO: string): boolean {
  if (dateISO < session.startDate) return false;
  if (session.endDate && dateISO > session.endDate) return false;
  if (!session.active && !(session.endDate && dateISO <= session.endDate)) return false;
  return session.weekdays.includes(weekdayOf(dateISO));
}

export function dayUseWeekdaysLabel(weekdays: number[]): string {
  return [1, 2, 3, 4, 5, 6, 0]
    .filter((d) => weekdays.includes(d))
    .map((d) => WEEKDAY_SHORT[d])
    .join(", ");
}

function rangeLabel(startMinute: number, endMinute: number) {
  return `${minuteToTime(startMinute)}–${minuteToTime(endMinute)}`;
}

export function dayUseHoursError(
  venue: { weekHours: unknown; openHour: number; closeHour: number },
  weekdays: number[],
  startMinute: number,
  endMinute: number,
): string | null {
  return classHoursError(venueWeekHours(venue), weekdays, startMinute, endMinute);
}

export type DayUseUpcomingDate = {
  date: string;
  label: string;
  count: number;
};

export type DayUseSessionDTO = {
  id: string;
  /** Data única quando o day use é avulso (yyyy-MM-dd); null quando é recorrente. */
  singleDate: string | null;
  weekdays: number[];
  weekdaysLabel: string;
  startMinute: number;
  endMinute: number;
  sandSport: string | null;
  sportLabel: string;
  visitorPriceCents: number;
  studentPriceCents: number;
  active: boolean;
  fieldIds: string[];
  fieldNames: string[];
  upcomingDates: DayUseUpcomingDate[];
};

export type DayUseCheckInDTO = {
  id: string;
  sessionId: string;
  name: string;
  phone: string | null;
  kind: string;
  kindLabel: string;
  amountCents: number;
  paymentMethod: string | null;
  paid: boolean;
};

export type DayUseBlockedField = {
  sessionId: string;
  fieldName: string;
  blockedByName: string;
};

export type DayUseBoard = {
  /** Períodos que ocupam a data aberta na agenda, com a lista de quem entrou. */
  today: {
    session: DayUseSessionDTO;
    checkIns: DayUseCheckInDTO[];
    totalCents: number;
    pendingCents: number;
  }[];
  /** Períodos ainda em vigor, para editar. */
  active: DayUseSessionDTO[];
  /** Próximas datas com day use, para alternar rápido e cadastrar quem vai em cada dia. */
  upcomingDates: DayUseUpcomingDate[];
  blocked: DayUseBlockedField[];
};

type SessionRow = {
  id: string;
  weekdays: number[];
  startMinute: number;
  endMinute: number;
  sandSport: string | null;
  visitorPriceCents: number;
  studentPriceCents: number;
  active: boolean;
  startDate: string;
  endDate: string | null;
  fields: { fieldId: string; field: { id: string; name: string } }[];
};

function computeSessionUpcomingDates(
  row: SessionRow,
  today: string,
  countsBySessionDate: Map<string, number>,
  limit = 6,
): DayUseUpcomingDate[] {
  if (!row.active) return [];
  if (row.endDate && row.endDate < today) return [];
  const out: DayUseUpcomingDate[] = [];
  const start = row.startDate > today ? row.startDate : today;
  for (let i = 0; i <= HORIZON_DAYS && out.length < limit; i++) {
    const d = addDaysISO(start, i);
    if (row.endDate && d > row.endDate) break;
    if (!dayUseRunsOn(row, d)) continue;
    out.push({
      date: d,
      label: dayUseSingleDateLabel(d),
      count: countsBySessionDate.get(`${row.id}|${d}`) ?? 0,
    });
  }
  return out;
}

function toSessionDTO(
  row: SessionRow,
  today: string,
  countsBySessionDate: Map<string, number>,
): DayUseSessionDTO {
  const fields = [...row.fields].sort((a, b) => a.field.name.localeCompare(b.field.name, "pt-BR"));
  const singleDate = isSingleDateSession(row) ? row.startDate : null;
  return {
    id: row.id,
    singleDate,
    weekdays: row.weekdays,
    weekdaysLabel: singleDate ? dayUseSingleDateLabel(singleDate) : dayUseWeekdaysLabel(row.weekdays),
    startMinute: row.startMinute,
    endMinute: row.endMinute,
    sandSport: row.sandSport,
    sportLabel: dayUseSportLabel(row.sandSport),
    visitorPriceCents: row.visitorPriceCents,
    studentPriceCents: row.studentPriceCents,
    active: row.active,
    fieldIds: fields.map((f) => f.fieldId),
    fieldNames: fields.map((f) => f.field.name),
    upcomingDates: computeSessionUpcomingDates(row, today, countsBySessionDate),
  };
}

const sessionInclude = {
  fields: { include: { field: { select: { id: true, name: true } } } },
} satisfies Prisma.DayUseSessionInclude;

/**
 * Coloca na agenda as quadras do day use deste dia.
 * Se o horário já foi ocupado por outra marcação, a quadra fica de fora e a aba mostra o aviso.
 */
export async function ensureDayUseBookingsForDate(venueId: string, dateISO: string) {
  const sessions = await prisma.dayUseSession.findMany({
    where: {
      venueId,
      startDate: { lte: dateISO },
      OR: [{ endDate: null }, { endDate: { gte: dateISO } }],
      weekdays: { has: weekdayOf(dateISO) },
    },
    include: sessionInclude,
  });

  for (const session of sessions) {
    if (!dayUseRunsOn(session, dateISO)) continue;
    for (const link of session.fields) {
      if (!link.field) continue;
      await placeDayUseBooking(session, link.fieldId, dateISO);
    }
  }
}

async function placeDayUseBooking(
  session: { id: string; startMinute: number; endMinute: number; sandSport: string | null },
  fieldId: string,
  dateISO: string,
) {
  const desired = {
    startMinute: session.startMinute,
    endMinute: session.endMinute,
    sandSport: session.sandSport,
  };
  const existing = await prisma.booking.findFirst({
    where: { dayUseSessionId: session.id, fieldId, date: dateISO },
    select: { id: true },
  });
  try {
    if (!existing) {
      await createBookingAtomic({
        fieldId,
        date: dateISO,
        startMinute: desired.startMinute,
        endMinute: desired.endMinute,
        responsibleName: "Day use",
        customerPhone: "",
        paymentMethod: "unpaid",
        paymentStatus: "not_required",
        recurrence: "dayuse",
        dayUseSessionId: session.id,
        sandSport: desired.sandSport,
        priceCents: null,
        source: "panel",
      });
    }
    await alignDayUseBooking(
      (
        existing ??
        (await prisma.booking.findFirst({
          where: { dayUseSessionId: session.id, fieldId, date: dateISO },
          select: { id: true },
        }))
      )?.id,
      fieldId,
      dateISO,
      desired,
    );
  } catch (err) {
    const msg = err instanceof Error ? err.message : "";
    if (msg === "CONFLICT" || msg === "CLOSED") return;
    throw err;
  }
}

async function alignDayUseBooking(
  bookingId: string | undefined,
  fieldId: string,
  dateISO: string,
  desired: { startMinute: number; endMinute: number; sandSport: string | null },
) {
  if (!bookingId) return;
  await prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM "Field" WHERE id = ${fieldId} FOR UPDATE`;
    const others = await tx.booking.findMany({
      where: { fieldId, date: dateISO, status: "confirmed", NOT: { id: bookingId } },
      select: { startMinute: true, endMinute: true },
    });
    if (
      others.some((b) => rangesOverlap(desired.startMinute, desired.endMinute, b.startMinute, b.endMinute))
    ) {
      throw new SlotError("CONFLICT", fieldId);
    }
    await tx.booking.update({
      where: { id: bookingId },
      data: {
        startMinute: desired.startMinute,
        endMinute: desired.endMinute,
        sandSport: desired.sandSport,
        responsibleName: "Day use",
        status: "confirmed",
        cancelledBy: null,
        priceCents: null,
        paymentStatus: "not_required",
      },
    });
  });
}

/** Depois de criar, editar ou encerrar: cancela o que deixou de valer e regrava os dias já abertos. */
export async function syncDayUseSession(sessionId: string, today: string) {
  const session = await prisma.dayUseSession.findUnique({
    where: { id: sessionId },
    include: sessionInclude,
  });
  if (!session) return;
  const fieldIds = new Set(session.fields.map((f) => f.fieldId));
  const placed = await prisma.booking.findMany({
    where: { dayUseSessionId: sessionId, date: { gte: today }, status: "confirmed" },
    select: { id: true, date: true, fieldId: true },
  });
  const drop = placed.filter((b) => !dayUseRunsOn(session, b.date) || !fieldIds.has(b.fieldId));
  if (drop.length > 0) {
    await prisma.booking.updateMany({
      where: { id: { in: drop.map((b) => b.id) } },
      data: { status: "cancelled", cancelledBy: "arena" },
    });
  }
  const dates = new Set<string>([
    today,
    ...(isSingleDateSession(session) ? [session.startDate] : []),
    ...placed.map((b) => b.date),
  ]);
  for (const date of dates) {
    if (!dayUseRunsOn(session, date)) continue;
    await ensureDayUseBookingsForDate(session.venueId, date);
  }
}

/**
 * Mensalista (e qualquer horário que se repete) não pode nascer em cima de um day use ainda em vigor.
 * A marcação avulsa de um dia já esbarra na quadra ocupada quando o dia é aberto.
 */
export async function dayUseOverlapError(input: {
  venueId: string;
  fieldId: string;
  weekdays: number[];
  startMinute: number;
  endMinute: number;
  fromDate: string;
}): Promise<string | null> {
  const sessions = await prisma.dayUseSession.findMany({
    where: {
      venueId: input.venueId,
      active: true,
      weekdays: { hasSome: input.weekdays },
      fields: { some: { fieldId: input.fieldId } },
      OR: [{ endDate: null }, { endDate: { gte: input.fromDate } }],
    },
    select: { startDate: true, endDate: true, weekdays: true, startMinute: true, endMinute: true },
  });
  const hit = sessions.find(
    (s) =>
      s.weekdays.some((d) => input.weekdays.includes(d)) &&
      rangesOverlap(input.startMinute, input.endMinute, s.startMinute, s.endMinute),
  );
  if (!hit) return null;
  const days = dayUseConflictWhenLabel(hit, input.weekdays);
  return `Esse horário é day use (${days} · ${rangeLabel(hit.startMinute, hit.endMinute)}).`;
}

type ConflictHit = { where: string; label: string };

/** Por que o período não pode ser gravado. Vazio = pode. */
export async function dayUseSaveConflicts(input: {
  venueId: string;
  fieldIds: string[];
  fieldNames: Map<string, string>;
  weekdays: number[];
  startMinute: number;
  endMinute: number;
  today: string;
  singleDate?: string | null;
  excludeSessionId?: string;
}): Promise<string | null> {
  const windowStart = input.singleDate ?? input.today;
  const windowEnd = input.singleDate ?? addDaysISO(input.today, HORIZON_DAYS);
  const hits: ConflictHit[] = [];

  const [classes, series, bookings, sessions] = await Promise.all([
    prisma.classGroup.findMany({
      where: {
        venueId: input.venueId,
        fieldId: { in: input.fieldIds },
        active: true,
        weekdays: { hasSome: input.weekdays },
        startDate: { lte: windowEnd },
        OR: [{ endDate: null }, { endDate: { gte: windowStart } }],
      },
      select: { name: true, fieldId: true, weekdays: true, startMinute: true, endMinute: true },
    }),
    prisma.weeklySeries.findMany({
      where: {
        fieldId: { in: input.fieldIds },
        active: true,
        weekday: { in: input.weekdays },
        startDate: { lte: windowEnd },
        OR: [{ endDate: null }, { endDate: { gte: windowStart } }],
      },
      select: { responsibleName: true, fieldId: true, weekday: true, startMinute: true, endMinute: true },
    }),
    prisma.booking.findMany({
      where: {
        fieldId: { in: input.fieldIds },
        status: "confirmed",
        date: { gte: windowStart, lte: windowEnd },
        classId: null,
        seriesId: null,
        dayUseSessionId: null,
      },
      select: { responsibleName: true, customerName: true, fieldId: true, date: true, startMinute: true, endMinute: true },
      orderBy: [{ date: "asc" }, { startMinute: "asc" }],
    }),
    prisma.dayUseSession.findMany({
      where: {
        venueId: input.venueId,
        active: true,
        id: input.excludeSessionId ? { not: input.excludeSessionId } : undefined,
        weekdays: { hasSome: input.weekdays },
        fields: { some: { fieldId: { in: input.fieldIds } } },
        startDate: { lte: windowEnd },
        OR: [{ endDate: null }, { endDate: { gte: windowStart } }],
      },
      include: { fields: { select: { fieldId: true } } },
    }),
  ]);

  const overlaps = (start: number, end: number) => rangesOverlap(input.startMinute, input.endMinute, start, end);
  const where = (fieldId: string) => input.fieldNames.get(fieldId) || "Quadra";

  for (const c of classes) {
    if (!c.weekdays.some((d) => input.weekdays.includes(d)) || !overlaps(c.startMinute, c.endMinute)) continue;
    hits.push({
      where: where(c.fieldId),
      label: `turma ${c.name} · ${dayUseWeekdaysLabel(c.weekdays.filter((d) => input.weekdays.includes(d)))} · ${rangeLabel(c.startMinute, c.endMinute)}`,
    });
  }
  for (const s of series) {
    if (!overlaps(s.startMinute, s.endMinute)) continue;
    hits.push({
      where: where(s.fieldId),
      label: `mensalista ${s.responsibleName} · ${WEEKDAY_EVERY[s.weekday]} · ${rangeLabel(s.startMinute, s.endMinute)}`,
    });
  }
  for (const b of bookings) {
    if (!input.weekdays.includes(weekdayOf(b.date)) || !overlaps(b.startMinute, b.endMinute)) continue;
    const [, m, d] = b.date.split("-");
    hits.push({
      where: where(b.fieldId),
      label: `${b.customerName || b.responsibleName} · ${d}/${m} · ${rangeLabel(b.startMinute, b.endMinute)}`,
    });
  }
  for (const s of sessions) {
    if (input.singleDate) {
      if (!dayUseRunsOn(s, input.singleDate) || !overlaps(s.startMinute, s.endMinute)) continue;
    } else {
      if (!s.weekdays.some((d) => input.weekdays.includes(d)) || !overlaps(s.startMinute, s.endMinute)) continue;
    }
    for (const link of s.fields) {
      if (!input.fieldIds.includes(link.fieldId)) continue;
      hits.push({
        where: where(link.fieldId),
        label: `day use · ${dayUseConflictWhenLabel(s, input.weekdays)} · ${rangeLabel(s.startMinute, s.endMinute)}`,
      });
    }
  }

  if (hits.length === 0) return null;
  const lines = hits.slice(0, MAX_LISTED).map((h) => `${h.where}: ${h.label}`);
  const more = hits.length > MAX_LISTED ? `\nE mais ${hits.length - MAX_LISTED}.` : "";
  return `Esse período bate com o que já está na agenda:\n${lines.join("\n")}${more}`;
}

export async function getDayUseBoard(venueId: string, dateISO: string): Promise<DayUseBoard> {
  const today = nowInArenaTimeZone().date;
  const horizonEnd = addDaysISO(today, HORIZON_DAYS);
  const [rows, checkIns, placed, dayBookings, upcomingCounts] = await Promise.all([
    prisma.dayUseSession.findMany({
      where: {
        venueId,
        OR: [{ active: true }, { endDate: { gte: dateISO } }],
      },
      include: sessionInclude,
      orderBy: [{ startMinute: "asc" }, { createdAt: "asc" }],
    }),
    prisma.dayUseCheckIn.findMany({
      where: { venueId, date: dateISO, voidedAt: null },
      orderBy: { createdAt: "asc" },
    }),
    prisma.booking.findMany({
      where: { date: dateISO, status: "confirmed", dayUseSessionId: { not: null } },
      select: { dayUseSessionId: true, fieldId: true },
    }),
    prisma.booking.findMany({
      where: { date: dateISO, status: "confirmed", dayUseSessionId: null },
      select: { fieldId: true, startMinute: true, endMinute: true, responsibleName: true },
    }),
    prisma.dayUseCheckIn.groupBy({
      by: ["sessionId", "date"],
      where: { venueId, voidedAt: null, date: { gte: today, lte: horizonEnd } },
      _count: { _all: true },
    }),
  ]);

  const countsBySessionDate = new Map<string, number>();
  const countsByDate = new Map<string, number>();
  for (const g of upcomingCounts) {
    countsBySessionDate.set(`${g.sessionId}|${g.date}`, g._count._all);
    countsByDate.set(g.date, (countsByDate.get(g.date) ?? 0) + g._count._all);
  }

  const running = rows.filter((s) => dayUseRunsOn(s, dateISO));
  const placedKeys = new Set(placed.map((b) => `${b.dayUseSessionId}|${b.fieldId}`));
  const blocked: DayUseBlockedField[] = [];
  for (const session of running) {
    for (const link of session.fields) {
      if (placedKeys.has(`${session.id}|${link.fieldId}`)) continue;
      const conflict = dayBookings.find(
        (b) =>
          b.fieldId === link.fieldId &&
          rangesOverlap(session.startMinute, session.endMinute, b.startMinute, b.endMinute),
      );
      if (!conflict) continue;
      blocked.push({
        sessionId: session.id,
        fieldName: link.field.name,
        blockedByName: conflict.responsibleName,
      });
    }
  }

  const bySession = new Map<string, DayUseCheckInDTO[]>();
  for (const c of checkIns) {
    const paid = c.amountCents === 0 || (c.paymentMethod !== null && c.paymentMethod !== "unpaid");
    const dto: DayUseCheckInDTO = {
      id: c.id,
      sessionId: c.sessionId,
      name: c.name,
      phone: c.phone,
      kind: c.kind,
      kindLabel: dayUseKindLabel(c.kind),
      amountCents: c.amountCents,
      paymentMethod: c.paymentMethod,
      paid,
    };
    bySession.set(c.sessionId, [...(bySession.get(c.sessionId) ?? []), dto]);
  }

  const activeRows = rows.filter((s) => s.active && (!s.endDate || s.endDate >= today));
  const active = activeRows.map((s) => toSessionDTO(s, today, countsBySessionDate));

  const upcomingDates: DayUseUpcomingDate[] = [];
  for (let i = 0; i <= HORIZON_DAYS && upcomingDates.length < 8; i++) {
    const d = addDaysISO(today, i);
    if (!activeRows.some((s) => dayUseRunsOn(s, d))) continue;
    upcomingDates.push({
      date: d,
      label: dayUseSingleDateLabel(d),
      count: countsByDate.get(d) ?? 0,
    });
  }

  return {
    today: running.map((session) => {
      const list = bySession.get(session.id) ?? [];
      return {
        session: toSessionDTO(session, today, countsBySessionDate),
        checkIns: list,
        totalCents: list.filter((c) => c.paid).reduce((n, c) => n + c.amountCents, 0),
        pendingCents: list.filter((c) => !c.paid).reduce((n, c) => n + c.amountCents, 0),
      };
    }),
    active,
    upcomingDates,
    blocked,
  };
}

/** Rótulos de day use para o aviso de conflito da turma. */
export async function dayUseConflictLabels(input: {
  venueId: string;
  fieldId: string;
  weekdays: number[];
  startMinute: number;
  endMinute: number;
  today: string;
}): Promise<{ name: string; label: string }[]> {
  const sessions = await prisma.dayUseSession.findMany({
    where: {
      venueId: input.venueId,
      active: true,
      weekdays: { hasSome: input.weekdays },
      fields: { some: { fieldId: input.fieldId } },
      OR: [{ endDate: null }, { endDate: { gte: input.today } }],
    },
    select: { startDate: true, endDate: true, weekdays: true, startMinute: true, endMinute: true },
  });
  return sessions
    .filter(
      (s) =>
        s.weekdays.some((d) => input.weekdays.includes(d)) &&
        rangesOverlap(input.startMinute, input.endMinute, s.startMinute, s.endMinute),
    )
    .map((s) => ({
      name: "Day use",
      label: `${dayUseConflictWhenLabel(s, input.weekdays)} · ${rangeLabel(s.startMinute, s.endMinute)}`,
    }));
}

export function parseDayUsePrice(raw: unknown, label: string): { ok: true; cents: number } | { ok: false; error: string } {
  const text = typeof raw === "string" ? raw.trim().replace(/^R\$\s*/i, "") : "";
  const match = /^(\d{1,5})(?:[.,](\d{1,2}))?$/.exec(text);
  if (!match) return { ok: false, error: `${label} inválido — use, por exemplo, 20 ou 20,00` };
  const cents = Number(match[1]) * 100 + Number((match[2] ?? "0").padEnd(2, "0"));
  if (!Number.isInteger(cents) || cents < 0 || cents > DAY_USE_PRICE_MAX_CENTS) {
    return { ok: false, error: `${label} inválido` };
  }
  return { ok: true, cents };
}

export type { WeekHours };
