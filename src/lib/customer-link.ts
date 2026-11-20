import { randomUUID } from "node:crypto";
import type { Prisma, PrismaClient } from "@prisma/client";
import { normalizeCustomerName, normalizePhone } from "./customers";

type Db = PrismaClient | Prisma.TransactionClient;

/**
 * A partir de quantos primeiros nomes diferentes o mesmo telefone vira número de preenchimento.
 * Primeiro nome: "Ana", "Ana Souza" e "ana" são a mesma pessoa; "Divino", "Fabio" e "Murilo", não.
 */
const GENERIC_NAMES = 3;

function firstName(name: string): string {
  return normalizeCustomerName(name).split(" ")[0];
}

export type LinkOptions = {
  /**
   * Conta os nomes já ligados ao telefone e marca como genérico a partir de GENERIC_NAMES.
   * Só para cadastros do painel: pela reserva pública qualquer um digita qualquer telefone,
   * e isso não pode desfazer o cadastro de outra pessoa.
   */
  detectGeneric: boolean;
};

/**
 * Cliente da arena para este telefone (cria se for novo). Null quando o telefone é inválido
 * ou genérico: o registro é gravado sem vínculo, como antes. O nome do cadastro não muda aqui.
 */
export async function linkCustomer(
  db: Db,
  venueId: string,
  phone: string | null | undefined,
  name: string | null | undefined,
  { detectGeneric }: LinkOptions,
): Promise<string | null> {
  const key = normalizePhone(phone);
  const display = (name ?? "").trim().replace(/\s+/g, " ");
  if (!key || !display) return null;

  const venue = await db.venue.findUnique({ where: { id: venueId }, select: { phone: true } });
  if (!venue) return null;
  const venuePhone = normalizePhone(venue.phone) === key;

  // Dois cadastros ao mesmo tempo com o mesmo telefone: a chave única deixa entrar só um.
  await db.$executeRaw`
    INSERT INTO "Customer" ("id", "venueId", "phone", "name", "generic", "updatedAt")
    VALUES (${randomUUID()}, ${venueId}, ${key}, ${display}, ${venuePhone}, now())
    ON CONFLICT ("venueId", "phone") DO NOTHING`;
  const customer = await db.customer.findUnique({
    where: { venueId_phone: { venueId, phone: key } },
    select: { id: true, generic: true },
  });
  if (!customer || customer.generic) return null;

  if (detectGeneric && (await namesOf(db, customer.id, display)) >= GENERIC_NAMES) {
    await markGeneric(db, customer.id);
    return null;
  }
  return customer.id;
}

/** Nomes cadastrados pelo painel; os da reserva pública não contam (ver LinkOptions). */
async function namesOf(db: Db, customerId: string, incoming: string): Promise<number> {
  const rows = await db.$queryRaw<{ name: string }[]>`
    SELECT "responsibleName" AS name FROM "Booking" WHERE "customerId" = ${customerId} AND source = 'panel'
    UNION SELECT "responsibleName" FROM "WeeklySeries" WHERE "customerId" = ${customerId}
    UNION SELECT name FROM "ClassStudent" WHERE "customerId" = ${customerId}
    UNION SELECT "customerName" FROM "Comanda" WHERE "customerId" = ${customerId} AND "customerName" IS NOT NULL`;
  return new Set([incoming, ...rows.map((r) => r.name)].map(firstName).filter(Boolean)).size;
}

/** Número de preenchimento: desliga tudo o que estava ligado a ele. */
async function markGeneric(db: Db, customerId: string) {
  await db.customer.update({ where: { id: customerId }, data: { generic: true } });
  await db.booking.updateMany({ where: { customerId }, data: { customerId: null } });
  await db.weeklySeries.updateMany({ where: { customerId }, data: { customerId: null } });
  await db.classStudent.updateMany({ where: { customerId }, data: { customerId: null } });
  await db.comanda.updateMany({ where: { customerId }, data: { customerId: null } });
}

/** Avulsas e mensalistas têm cliente; turma e evento, não. */
export function bookingHasCustomer(b: { recurrence?: string | null; eventId?: string | null; classId?: string | null }) {
  const recurrence = b.recurrence ?? "none";
  return recurrence !== "class" && recurrence !== "event" && recurrence !== "dayuse" && !b.eventId && !b.classId;
}
