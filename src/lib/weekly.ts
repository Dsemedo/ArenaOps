import { prisma } from "./db";
import { createBookingAtomic } from "./bookings";
import { rangesOverlap, weekdayOf } from "./time";

export type BlockedMensalista = {
  seriesId: string;
  fieldId: string;
  fieldName: string;
  responsibleName: string;
  customerPhone: string;
  startMinute: number;
  endMinute: number;
  blockedByName: string;
};

/**
 * Lazily materialize weekly series bookings for a given date across all fields of a venue.
 */
export async function ensureWeeklyBookingsForDate(venueId: string, dateISO: string) {
  const weekday = weekdayOf(dateISO);
  const fields = await prisma.field.findMany({
    where: { venueId, active: true },
    select: { id: true },
  });
  if (fields.length === 0) return;

  const fieldIds = fields.map((f) => f.id);
  const seriesList = await prisma.weeklySeries.findMany({
    where: {
      fieldId: { in: fieldIds },
      weekday,
      active: true,
      startDate: { lte: dateISO },
      OR: [{ endDate: null }, { endDate: { gte: dateISO } }],
    },
  });

  for (const series of seriesList) {
    const existing = await prisma.booking.findFirst({
      where: { seriesId: series.id, date: dateISO },
    });
    if (existing) continue;

    try {
      await createBookingAtomic({
        fieldId: series.fieldId,
        date: dateISO,
        startMinute: series.startMinute,
        endMinute: series.endMinute,
        customerName: series.customerName,
        responsibleName: series.responsibleName,
        customerPhone: series.customerPhone,
        notes: series.notes,
        paymentMethod: series.paymentMethod,
        priceCents: series.priceCents,
        ballRentalCents: series.ballRentalCents,
        sandSport: series.sandSport,
        recurrence: "weekly",
        seriesId: series.id,
        createdById: series.createdById,
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : "";
      // Horário já ocupado por avulso, ou agenda fechada nesse dia: não entra.
      if (msg === "CONFLICT" || msg === "CLOSED") continue;
      throw err;
    }
  }
}

/** Active mensalistas that should appear on this date but could not (slot taken). */
export async function getBlockedMensalistasForDate(
  venueId: string,
  dateISO: string,
): Promise<BlockedMensalista[]> {
  const weekday = weekdayOf(dateISO);
  const fields = await prisma.field.findMany({
    where: { venueId, active: true },
    select: { id: true, name: true },
  });
  if (fields.length === 0) return [];

  const fieldIds = fields.map((f) => f.id);
  const fieldNameById = new Map(fields.map((f) => [f.id, f.name]));

  const seriesList = await prisma.weeklySeries.findMany({
    where: {
      fieldId: { in: fieldIds },
      weekday,
      active: true,
      startDate: { lte: dateISO },
      OR: [{ endDate: null }, { endDate: { gte: dateISO } }],
    },
  });

  if (seriesList.length === 0) return [];

  const [seriesBookings, dayBookings] = await Promise.all([
    prisma.booking.findMany({
      where: {
        date: dateISO,
        seriesId: { in: seriesList.map((s) => s.id) },
      },
      select: { seriesId: true },
    }),
    prisma.booking.findMany({
      where: {
        date: dateISO,
        fieldId: { in: fieldIds },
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

  const materialized = new Set(
    seriesBookings.map((b) => b.seriesId).filter((id): id is string => !!id),
  );

  const blocked: BlockedMensalista[] = [];
  for (const series of seriesList) {
    if (materialized.has(series.id)) continue;

    const overlap = dayBookings.find(
      (b) =>
        b.fieldId === series.fieldId &&
        rangesOverlap(series.startMinute, series.endMinute, b.startMinute, b.endMinute),
    );
    if (!overlap) continue;

    blocked.push({
      seriesId: series.id,
      fieldId: series.fieldId,
      fieldName: fieldNameById.get(series.fieldId) || "Campo",
      responsibleName: series.responsibleName,
      customerPhone: series.customerPhone,
      startMinute: series.startMinute,
      endMinute: series.endMinute,
      blockedByName: overlap.responsibleName,
    });
  }

  return blocked;
}
