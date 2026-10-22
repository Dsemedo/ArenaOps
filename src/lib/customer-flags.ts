import { Prisma } from "@prisma/client";
import { prisma } from "./db";
import { customerKeyOf, type CustomerFlag } from "./customers";
import { hasEnded, type ArenaNow } from "./time";

/** Com menos dígitos o telefone não identifica ninguém (campo vazio, número de preenchimento curto). */
const MIN_PHONE_DIGITS = 8;

type Target = {
  id: string;
  date: string;
  startMinute: number;
  responsibleName: string;
  customerPhone: string;
  recurrence: string;
  eventId: string | null;
};

type PastRow = {
  id: string;
  date: string;
  startMinute: number;
  endMinute: number;
  status: string;
  notRealizedAt: Date | null;
  cancelledBy: string | null;
  responsibleName: string;
  customerPhone: string;
};

const digitsOf = (phone: string) => phone.replace(/\D/g, "");

/**
 * Aviso para avulsas e reservas do link: a última reserva anterior da mesma pessoa
 * (telefone + nome) foi "não pagou / não veio" ou cancelada pelo cliente.
 * Reservas ainda por acontecer e cancelamentos da arena não contam como "última vez".
 */
export async function customerFlagsFor(
  venueId: string,
  bookings: Target[],
  now: ArenaNow,
): Promise<Record<string, CustomerFlag>> {
  const targets = bookings.filter(
    (b) => b.recurrence === "none" && !b.eventId && digitsOf(b.customerPhone).length >= MIN_PHONE_DIGITS,
  );
  if (targets.length === 0) return {};

  const digits = [...new Set(targets.map((b) => digitsOf(b.customerPhone)))];
  const maxDate = targets.reduce((max, b) => (b.date > max ? b.date : max), targets[0].date);
  const rows = await prisma.$queryRaw<PastRow[]>`
    SELECT b.id, b.date, b."startMinute", b."endMinute", b.status, b."notRealizedAt", b."cancelledBy",
           b."responsibleName", b."customerPhone"
    FROM "Booking" b
    JOIN "Field" f ON f.id = b."fieldId"
    WHERE f."venueId" = ${venueId}
      AND b.recurrence = 'none'
      AND b."eventId" IS NULL
      AND b.date <= ${maxDate}
      AND regexp_replace(b."customerPhone", '\\D', '', 'g') IN (${Prisma.join(digits)})`;

  const counts = (r: PastRow) =>
    r.status === "cancelled" ? r.cancelledBy === "customer" : r.status === "confirmed" && hasEnded(r.date, r.endMinute, now);
  const byKey = new Map<string, PastRow[]>();
  for (const r of rows) {
    if (!counts(r)) continue;
    const key = customerKeyOf(r.customerPhone, r.responsibleName);
    byKey.set(key, [...(byKey.get(key) ?? []), r]);
  }

  const flags: Record<string, CustomerFlag> = {};
  for (const b of targets) {
    const previous = (byKey.get(customerKeyOf(b.customerPhone, b.responsibleName)) ?? [])
      .filter((r) => r.id !== b.id && (r.date < b.date || (r.date === b.date && r.startMinute < b.startMinute)))
      .sort((x, y) => y.date.localeCompare(x.date) || y.startMinute - x.startMinute)[0];
    if (!previous) continue;
    if (previous.status === "cancelled") flags[b.id] = { kind: "cancelled", date: previous.date };
    else if (previous.notRealizedAt) flags[b.id] = { kind: "notRealized", date: previous.date };
  }
  return flags;
}
