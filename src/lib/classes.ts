import { prisma } from "./db";
import { CLASS_CHANGE_CANCEL, createBookingAtomic, reviveClassBookingAtomic } from "./bookings";
import { rangesOverlap, weekdayOf } from "./time";
import { priceForDuration } from "./money";

export { CLASS_CHANGE_CANCEL };

export type BlockedClass = {
  classId: string;
  fieldId: string;
  fieldName: string;
  className: string;
  startMinute: number;
  endMinute: number;
  blockedByName: string;
};

/** Aula da turma que já ocupa o dia: tudo, menos a cancelada por mudança na turma (essa volta). */
const countsForDay = {
  OR: [{ status: { not: "cancelled" } }, { cancelledBy: null }, { cancelledBy: { not: CLASS_CHANGE_CANCEL } }],
};

/** Valor de cada aula: valor por hora da turma × duração; null = a combinar. */
export function classLessonPrice(hourlyPriceCents: number | null, startMinute: number, endMinute: number) {
  return priceForDuration(hourlyPriceCents, endMinute - startMinute);
}

function classRunsOn(
  c: { weekdays: number[]; startDate: string; endDate: string | null; active: boolean },
  dateISO: string,
) {
  if (!c.active) return false;
  if (dateISO < c.startDate) return false;
  if (c.endDate && dateISO > c.endDate) return false;
  return c.weekdays.includes(weekdayOf(dateISO));
}

/** Materializa marcações de turmas no dia (mesmo espírito dos mensalistas). */
export async function ensureClassBookingsForDate(venueId: string, dateISO: string) {
  const weekday = weekdayOf(dateISO);
  const classes = await prisma.classGroup.findMany({
    where: {
      venueId,
      active: true,
      startDate: { lte: dateISO },
      OR: [{ endDate: null }, { endDate: { gte: dateISO } }],
      weekdays: { has: weekday },
      field: { active: true },
    },
  });

  for (const c of classes) {
    if (!classRunsOn(c, dateISO)) continue;
    const existing = await prisma.booking.findFirst({
      where: { classId: c.id, date: dateISO },
      select: { id: true, status: true, cancelledBy: true },
    });
    const revive = existing?.status === "cancelled" && existing.cancelledBy === CLASS_CHANGE_CANCEL;
    if (existing && !revive) continue;

    const lesson = {
      fieldId: c.fieldId,
      date: dateISO,
      startMinute: c.startMinute,
      endMinute: c.endMinute,
      responsibleName: c.name,
      customerPhone: c.coachPhone?.trim() || "",
      notes: c.notes,
      priceCents: classLessonPrice(c.hourlyPriceCents, c.startMinute, c.endMinute),
    };
    try {
      if (existing) {
        await reviveClassBookingAtomic(existing.id, lesson);
      } else {
        await createBookingAtomic({ ...lesson, paymentMethod: "unpaid", recurrence: "class", classId: c.id });
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : "";
      if (msg === "CONFLICT" || msg === "CLOSED") continue;
      throw err;
    }
  }
}

/** Turmas ativas neste dia que não puderam materializar (slot ocupado). */
export async function getBlockedClassesForDate(
  venueId: string,
  dateISO: string,
): Promise<BlockedClass[]> {
  const weekday = weekdayOf(dateISO);
  const classes = await prisma.classGroup.findMany({
    where: {
      venueId,
      active: true,
      startDate: { lte: dateISO },
      OR: [{ endDate: null }, { endDate: { gte: dateISO } }],
      weekdays: { has: weekday },
      field: { active: true },
    },
    include: { field: { select: { id: true, name: true } } },
  });
  if (classes.length === 0) return [];

  const [classBookings, dayBookings] = await Promise.all([
    prisma.booking.findMany({
      where: { date: dateISO, classId: { in: classes.map((c) => c.id) }, ...countsForDay },
      select: { classId: true },
    }),
    prisma.booking.findMany({
      where: {
        date: dateISO,
        fieldId: { in: classes.map((c) => c.fieldId) },
        status: "confirmed",
      },
      select: {
        fieldId: true,
        startMinute: true,
        endMinute: true,
        responsibleName: true,
      },
    }),
  ]);

  const materialized = new Set(classBookings.map((b) => b.classId).filter(Boolean));
  const blocked: BlockedClass[] = [];

  for (const c of classes) {
    if (materialized.has(c.id)) continue;
    const conflict = dayBookings.find(
      (b) =>
        b.fieldId === c.fieldId &&
        rangesOverlap(c.startMinute, c.endMinute, b.startMinute, b.endMinute),
    );
    if (!conflict) continue;
    blocked.push({
      classId: c.id,
      fieldId: c.fieldId,
      fieldName: c.field.name,
      className: c.name,
      startMinute: c.startMinute,
      endMinute: c.endMinute,
      blockedByName: conflict.responsibleName,
    });
  }

  return blocked;
}
