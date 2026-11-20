import { prisma } from "./db";
import { dayUseConflictLabels } from "./day-use";
import { addDaysISO, minuteToTime, rangesOverlap, weekdayOf } from "./time";

/** Até onde olhar reservas avulsas e de eventos ao conferir o espaço de uma turma. */
const HORIZON_DAYS = 56;
const MAX_BOOKINGS_LISTED = 6;
const WEEKDAY_SHORT = ["Dom", "Seg", "Ter", "Qua", "Qui", "Sex", "Sáb"];
const WEEKDAY_EVERY = ["todo domingo", "toda segunda", "toda terça", "toda quarta", "toda quinta", "toda sexta", "todo sábado"];

export type SlotConflicts = {
  classes: { id: string; name: string; label: string }[];
  series: { name: string; label: string }[];
  bookings: { name: string; label: string }[];
  /** Reservas além das listadas */
  moreBookings: number;
  dayUses: { name: string; label: string }[];
};

/** Outra turma no espaço escolhido: trocar as duas de espaço (ela vai para o espaço antigo desta). */
export type ClassSwapOffer = {
  classId: string;
  className: string;
  toFieldName: string;
  /** Não dá para trocar: o que ocupa o espaço antigo nos horários da outra turma */
  blockedBy: string[] | null;
};

/** Resposta da ação quando o espaço está ocupado (a tela mostra e pergunta o que fazer). */
export type ClassSlotConflictDTO = SlotConflicts & {
  fieldName: string;
  fromFieldName: string | null;
  swap: ClassSwapOffer | null;
};

export function hasConflicts(c: SlotConflicts) {
  return c.classes.length + c.series.length + c.bookings.length + c.dayUses.length > 0;
}

function range(startMinute: number, endMinute: number) {
  return `${minuteToTime(startMinute)}–${minuteToTime(endMinute)}`;
}

function daysLabel(weekdays: number[]) {
  return [1, 2, 3, 4, 5, 6, 0].filter((d) => weekdays.includes(d)).map((d) => WEEKDAY_SHORT[d]).join(", ");
}

/**
 * O que já ocupa o espaço nos dias e horário de uma turma: outras turmas, mensalistas e reservas
 * (avulsas e de eventos) das próximas semanas. Nesses dias a turma não entraria na Agenda.
 */
export async function findClassSlotConflicts(input: {
  venueId: string;
  fieldId: string;
  weekdays: number[];
  startMinute: number;
  endMinute: number;
  excludeClassIds: string[];
  today: string;
}): Promise<SlotConflicts> {
  const { fieldId, weekdays, startMinute, endMinute, today } = input;
  const horizonEnd = addDaysISO(today, HORIZON_DAYS);
  const overlaps = (r: { startMinute: number; endMinute: number }) =>
    rangesOverlap(startMinute, endMinute, r.startMinute, r.endMinute);

  const [classes, series, bookings] = await Promise.all([
    prisma.classGroup.findMany({
      where: {
        venueId: input.venueId,
        fieldId,
        active: true,
        id: { notIn: input.excludeClassIds },
        weekdays: { hasSome: weekdays },
      },
      select: { id: true, name: true, weekdays: true, startMinute: true, endMinute: true },
    }),
    prisma.weeklySeries.findMany({
      where: {
        fieldId,
        active: true,
        weekday: { in: weekdays },
        startDate: { lte: horizonEnd },
        OR: [{ endDate: null }, { endDate: { gte: today } }],
      },
      select: { responsibleName: true, weekday: true, startMinute: true, endMinute: true },
    }),
    prisma.booking.findMany({
      where: {
        fieldId,
        status: "confirmed",
        date: { gte: today, lte: horizonEnd },
        classId: null,
        seriesId: null,
      },
      select: { responsibleName: true, customerName: true, date: true, startMinute: true, endMinute: true },
      orderBy: [{ date: "asc" }, { startMinute: "asc" }],
    }),
  ]);

  const classHits = classes.filter(overlaps).map((c) => ({
    id: c.id,
    name: c.name,
    label: `${daysLabel(c.weekdays.filter((d) => weekdays.includes(d)))} · ${range(c.startMinute, c.endMinute)}`,
  }));
  const seriesHits = series.filter(overlaps).map((s) => ({
    name: s.responsibleName,
    label: `mensalista ${WEEKDAY_EVERY[s.weekday]} · ${range(s.startMinute, s.endMinute)}`,
  }));
  const bookingHits = bookings
    .filter((b) => weekdays.includes(weekdayOf(b.date)) && overlaps(b))
    .map((b) => {
      const [, m, d] = b.date.split("-");
      return { name: b.customerName || b.responsibleName, label: `${d}/${m} · ${range(b.startMinute, b.endMinute)}` };
    });

  const dayUses = await dayUseConflictLabels({
    venueId: input.venueId,
    fieldId,
    weekdays,
    startMinute,
    endMinute,
    today,
  });

  return {
    classes: classHits,
    series: seriesHits,
    bookings: bookingHits.slice(0, MAX_BOOKINGS_LISTED),
    moreBookings: Math.max(0, bookingHits.length - MAX_BOOKINGS_LISTED),
    dayUses,
  };
}
