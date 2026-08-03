import { prisma } from "./db";
import { createBookingAtomic } from "./bookings";
import { weekdayOf } from "./time";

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
        recurrence: "weekly",
        seriesId: series.id,
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : "";
      if (msg === "CONFLICT") {
        // Slot already taken by a one-off booking — skip materialization
        continue;
      }
      throw err;
    }
  }
}
