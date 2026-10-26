import type { Prisma } from "@prisma/client";
import { linesTotal, type ComandaDTO } from "./comandas";
import { nowInArenaTimeZone } from "./time";

/** O que a comanda precisa carregar para virar DTO. */
export const COMANDA_INCLUDE = {
  items: { orderBy: { createdAt: "asc" } },
  booking: { select: { date: true, startMinute: true, endMinute: true, fieldId: true, responsibleName: true } },
  event: {
    select: {
      name: true,
      date: true,
      startMinute: true,
      endMinute: true,
      bookings: { where: { status: "confirmed" }, select: { fieldId: true } },
    },
  },
} satisfies Prisma.ComandaInclude;

export type ComandaRow = Prisma.ComandaGetPayload<{ include: typeof COMANDA_INCLUDE }>;

export function toComandaDTO(c: ComandaRow, fieldNameById: Map<string, string>): ComandaDTO {
  const names = (ids: string[]) =>
    [...fieldNameById.keys()].filter((id) => ids.includes(id)).map((id) => fieldNameById.get(id)).join(", ");
  const ref = c.event
    ? {
        title: c.event.name,
        date: c.event.date,
        startMinute: c.event.startMinute,
        endMinute: c.event.endMinute,
        fieldNames: names(c.event.bookings.map((b) => b.fieldId)),
      }
    : c.booking
      ? {
          title: c.booking.responsibleName,
          date: c.booking.date,
          startMinute: c.booking.startMinute,
          endMinute: c.booking.endMinute,
          fieldNames: names([c.booking.fieldId]),
        }
      : null;
  const items = c.items.map((i) => ({
    id: i.id,
    name: i.name,
    unitPriceCents: i.unitPriceCents,
    quantity: i.quantity,
  }));
  return {
    id: c.id,
    status: c.status === "closed" ? "closed" : "open",
    paymentMethod: c.paymentMethod,
    bookingId: c.bookingId,
    eventId: c.eventId,
    ref,
    avulsa:
      !c.bookingId && !c.eventId && c.customerName
        ? { name: c.customerName, phone: c.customerPhone, date: nowInArenaTimeZone(c.createdAt).date }
        : null,
    items,
    totalCents: linesTotal(items),
  };
}
