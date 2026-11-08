import { Prisma } from "@prisma/client";
import { prisma } from "./db";
import { customerOfKey } from "./customer-data";
import {
  CUSTOMER_NAME_MAX,
  CUSTOMER_RECORD_PREFIX,
  DELETE_CONFIRM_WORD,
  DELETED_CUSTOMER_NAME,
  customerKeyOf,
  customerRecordKey,
  isDeletedCustomer,
  normalizePhone,
} from "./customers";
import { formatPhoneBR } from "./phone";
import { hasEnded, type ArenaNow } from "./time";

type Result<T = object> = ({ ok: true } & T) | { ok: false; error: string };

/** Tudo o que é da pessoa nesta arena: pelo cadastro, ou (sem cadastro) pelo telefone + nome digitados. */
async function recordsOf(venueId: string, key: string) {
  if (key === customerKeyOf("", DELETED_CUSTOMER_NAME)) return null;
  const customer = await customerOfKey(venueId, key);
  if (key.startsWith(CUSTOMER_RECORD_PREFIX) && !customer) return null;

  let bookingIds: string[];
  let seriesIds: string[];
  let studentIds: string[] = [];
  let comandaIds: string[];
  if (customer) {
    const where = { customerId: customer.id };
    const [b, s, st, c] = await Promise.all([
      prisma.booking.findMany({ where: { ...where, field: { venueId } }, select: { id: true } }),
      prisma.weeklySeries.findMany({ where: { ...where, field: { venueId } }, select: { id: true } }),
      prisma.classStudent.findMany({ where: { ...where, class: { venueId } }, select: { id: true } }),
      prisma.comanda.findMany({ where: { ...where, venueId }, select: { id: true } }),
    ]);
    [bookingIds, seriesIds, studentIds, comandaIds] = [b, s, st, c].map((rows) => rows.map((r) => r.id));
  } else {
    const sameKey = (phone: string | null, name: string | null) =>
      !isDeletedCustomer(name, phone) && customerKeyOf(phone ?? "", name ?? "") === key;
    const [b, s, c] = await Promise.all([
      prisma.booking.findMany({
        where: { field: { venueId }, customerId: null, recurrence: { in: ["none", "weekly"] }, eventId: null },
        select: { id: true, customerPhone: true, responsibleName: true },
      }),
      prisma.weeklySeries.findMany({
        where: { field: { venueId }, customerId: null },
        select: { id: true, customerPhone: true, responsibleName: true },
      }),
      prisma.comanda.findMany({
        where: { venueId, customerId: null, bookingId: null, eventId: null, customerName: { not: null } },
        select: { id: true, customerPhone: true, customerName: true },
      }),
    ]);
    bookingIds = b.filter((r) => sameKey(r.customerPhone, r.responsibleName)).map((r) => r.id);
    seriesIds = s.filter((r) => sameKey(r.customerPhone, r.responsibleName)).map((r) => r.id);
    comandaIds = c.filter((r) => sameKey(r.customerPhone, r.customerName)).map((r) => r.id);
  }
  if (!customer && bookingIds.length + seriesIds.length + comandaIds.length === 0) return null;
  return { customer, bookingIds, seriesIds, studentIds, comandaIds };
}

/**
 * Corrige nome e telefone. Vale para o cadastro e para tudo o que é da pessoa (reservas,
 * mensalista, matrícula, comandas), para a Agenda e o WhatsApp usarem o dado certo.
 * Sem cadastro (telefone inválido ou genérico), cria o cadastro com o telefone informado.
 */
export async function updateCustomer(
  venueId: string,
  key: string,
  rawName: string,
  rawPhone: string,
): Promise<Result<{ key: string }>> {
  const name = rawName.trim().replace(/\s+/g, " ");
  if (name.length < 2) return { ok: false, error: "Informe o nome do cliente" };
  if (name.length > CUSTOMER_NAME_MAX) return { ok: false, error: "Nome muito longo" };
  if (name === DELETED_CUSTOMER_NAME) return { ok: false, error: "Escolha outro nome" };
  const phone = normalizePhone(rawPhone);
  if (!phone) return { ok: false, error: "Telefone inválido: use DDD + número" };
  const display = formatPhoneBR(phone);

  const records = await recordsOf(venueId, key);
  if (!records) return { ok: false, error: "Cliente não encontrado" };

  const [venue, owner] = await Promise.all([
    prisma.venue.findUnique({ where: { id: venueId }, select: { phone: true } }),
    prisma.customer.findUnique({
      where: { venueId_phone: { venueId, phone } },
      select: { id: true, name: true, generic: true },
    }),
  ]);
  if (normalizePhone(venue?.phone) === phone) {
    return { ok: false, error: "Esse é o telefone da arena; use o telefone do cliente" };
  }
  if (owner && owner.id !== records.customer?.id) {
    return {
      ok: false,
      error: owner.generic
        ? "Esse telefone é usado por várias pessoas (número de preenchimento) e não pode identificar um cliente"
        : `Esse telefone já é do cliente ${owner.name}`,
    };
  }

  try {
    const id = await prisma.$transaction(async (tx) => {
      const customerId = records.customer
        ? (await tx.customer.update({ where: { id: records.customer.id }, data: { name, phone }, select: { id: true } })).id
        : (await tx.customer.create({ data: { venueId, name, phone }, select: { id: true } })).id;
      await tx.booking.updateMany({
        where: { id: { in: records.bookingIds } },
        data: { responsibleName: name, customerPhone: display, customerId },
      });
      await tx.weeklySeries.updateMany({
        where: { id: { in: records.seriesIds } },
        data: { responsibleName: name, customerPhone: display, customerId },
      });
      await tx.classStudent.updateMany({
        where: { id: { in: records.studentIds } },
        data: { name, phone: display, customerId },
      });
      await tx.comanda.updateMany({
        where: { id: { in: records.comandaIds } },
        data: { customerName: name, customerPhone: display, customerId },
      });
      return customerId;
    });
    return { ok: true, key: customerRecordKey(id) };
  } catch (err) {
    // Outro cadastro pegou o mesmo telefone ao mesmo tempo.
    if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002") {
      return { ok: false, error: "Esse telefone já é de outro cliente" };
    }
    throw err;
  }
}

/**
 * Exclui o cliente: some da lista e o nome, o telefone e as observações saem do histórico.
 * As reservas e pagamentos passados continuam no faturamento como "Cliente excluído".
 * Não exclui quem ainda tem compromisso em aberto.
 */
export async function deleteCustomer(
  venueId: string,
  key: string,
  confirmation: string,
  now: ArenaNow,
): Promise<Result> {
  if (confirmation.trim().toUpperCase() !== DELETE_CONFIRM_WORD) {
    return { ok: false, error: `Digite ${DELETE_CONFIRM_WORD} para confirmar` };
  }
  const records = await recordsOf(venueId, key);
  if (!records) return { ok: false, error: "Cliente não encontrado" };

  const [bookings, series, students, openComandas] = await Promise.all([
    prisma.booking.findMany({
      where: { id: { in: records.bookingIds }, status: "confirmed" },
      select: { date: true, endMinute: true },
    }),
    prisma.weeklySeries.count({
      where: { id: { in: records.seriesIds }, active: true, OR: [{ endDate: null }, { endDate: { gte: now.date } }] },
    }),
    prisma.classStudent.count({ where: { id: { in: records.studentIds }, active: true } }),
    prisma.comanda.count({ where: { id: { in: records.comandaIds }, status: "open" } }),
  ]);
  const upcoming = bookings.filter((b) => !hasEnded(b.date, b.endMinute, now)).length;
  const pending = [
    upcoming > 0 && `cancelar ${upcoming === 1 ? "a próxima reserva" : `as ${upcoming} próximas reservas`}`,
    series > 0 && "encerrar o mensalista",
    students > 0 && "encerrar a matrícula na turma",
    openComandas > 0 && "fechar a comanda aberta",
  ].filter(Boolean);
  if (pending.length > 0) {
    return { ok: false, error: `Antes de excluir, é preciso ${pending.join(", ")}.` };
  }

  await prisma.$transaction(async (tx) => {
    const erased = { responsibleName: DELETED_CUSTOMER_NAME, customerName: null, customerPhone: "", notes: null, customerId: null };
    await tx.booking.updateMany({ where: { id: { in: records.bookingIds } }, data: erased });
    await tx.weeklySeries.updateMany({ where: { id: { in: records.seriesIds } }, data: erased });
    await tx.classStudent.updateMany({
      where: { id: { in: records.studentIds } },
      data: { name: DELETED_CUSTOMER_NAME, phone: "", customerId: null },
    });
    await tx.comanda.updateMany({
      where: { id: { in: records.comandaIds } },
      data: { customerName: DELETED_CUSTOMER_NAME, customerPhone: null, customerId: null },
    });
    if (records.customer) await tx.customer.delete({ where: { id: records.customer.id } });
  });
  return { ok: true };
}
