import type { Prisma } from "@prisma/client";
import { prisma } from "./db";
import { rangesOverlap } from "./time";
import { isClosed } from "./closures";
import { bookingHasCustomer, linkCustomer } from "./customer-link";

export type BookingFields = {
  fieldId: string;
  date: string;
  startMinute: number;
  endMinute: number;
  customerName?: string | null;
  responsibleName: string;
  customerPhone: string;
  notes?: string | null;
  paymentMethod?: string;
  recurrence?: "none" | "weekly" | "class" | "event" | "dayuse";
  seriesId?: string | null;
  classId?: string | null;
  eventId?: string | null;
  dayUseSessionId?: string | null;
  status?: string;
};

/** Conflito ou fechamento num espaço específico (a mensagem continua "CONFLICT" / "CLOSED"). */
export class SlotError extends Error {
  constructor(
    message: "CONFLICT" | "CLOSED",
    readonly fieldId: string,
  ) {
    super(message);
  }
}

export type CreateBookingInput = BookingFields & {
  source?: "panel" | "public";
  priceCents?: number | null;
  ballRentalCents?: number | null;
  sandSport?: string | null;
  publicTokenHash?: string | null;
  /** Resolvido por createBookingAtomic antes da transação; nunca vem do formulário */
  customerId?: string | null;
  /** Usuário do painel que marcou (vem da sessão, nunca do formulário) */
  createdById?: string | null;
  paymentStatus?: string;
  mpPreferenceId?: string | null;
};

export type UpdateBookingInput = BookingFields & {
  bookingId: string;
  /** undefined mantém o valor atual */
  priceCents?: number | null;
  ballRentalCents?: number | null;
  sandSport?: string | null;
};

const MAX_RETRIES = 5;
/** Transação que grava vários espaços de uma vez: o padrão de 5 s é curto com o banco remoto. */
export const LONG_TX = { maxWait: 10_000, timeout: 20_000 };
/** Erros que não adianta tentar de novo. */
const FINAL_ERRORS = new Set(["CONFLICT", "CLOSED", "EVENT", "Reserva não encontrada", "Evento não encontrado"]);

/** Com o campo já travado: recusa horário que cai num fechamento da agenda. */
async function assertNotClosedInTx(
  tx: Prisma.TransactionClient,
  fieldId: string,
  date: string,
  startMinute: number,
  endMinute: number,
) {
  const field = await tx.field.findUnique({ where: { id: fieldId }, select: { venueId: true } });
  if (!field) return;
  const closures = await tx.venueClosure.findMany({
    where: { venueId: field.venueId, startDate: { lte: date }, endDate: { gte: date } },
  });
  if (isClosed(closures, fieldId, date, startMinute, endMinute)) throw new SlotError("CLOSED", fieldId);
}

/** Trava o campo, checa fechamento e conflito e cria a reserva dentro de uma transação já aberta. */
async function createBookingInTx(tx: Prisma.TransactionClient, input: CreateBookingInput) {
  await tx.$queryRaw`SELECT id FROM "Field" WHERE id = ${input.fieldId} FOR UPDATE`;
  await assertNotClosedInTx(tx, input.fieldId, input.date, input.startMinute, input.endMinute);

  const existing = await tx.booking.findMany({
    where: {
      fieldId: input.fieldId,
      date: input.date,
      status: "confirmed",
    },
  });

  const conflict = existing.find((b) =>
    rangesOverlap(input.startMinute, input.endMinute, b.startMinute, b.endMinute),
  );
  if (conflict) {
    throw new SlotError("CONFLICT", input.fieldId);
  }

  if (input.seriesId) {
    const dup = await tx.booking.findFirst({
      where: { seriesId: input.seriesId, date: input.date },
    });
    if (dup) return dup;
  }
  if (input.classId) {
    const dup = await tx.booking.findFirst({
      where: { classId: input.classId, date: input.date },
    });
    if (dup) return dup;
  }
  if (input.dayUseSessionId) {
    const dup = await tx.booking.findFirst({
      where: { dayUseSessionId: input.dayUseSessionId, fieldId: input.fieldId, date: input.date },
    });
    if (dup) return dup;
  }

  return tx.booking.create({
    data: {
      fieldId: input.fieldId,
      date: input.date,
      startMinute: input.startMinute,
      endMinute: input.endMinute,
      customerName: input.customerName || null,
      responsibleName: input.responsibleName,
      customerPhone: input.customerPhone,
      notes: input.notes || null,
      paymentMethod: input.paymentMethod || "unpaid",
      paymentStatus: input.paymentStatus || "not_required",
      recurrence: input.recurrence || "none",
      seriesId: input.seriesId || null,
      classId: input.classId || null,
      eventId: input.eventId || null,
      dayUseSessionId: input.dayUseSessionId || null,
      status: input.status || "confirmed",
      source: input.source || "panel",
      priceCents: input.priceCents ?? null,
      ballRentalCents: input.ballRentalCents ?? null,
      sandSport: input.sandSport ?? null,
      publicTokenHash: input.publicTokenHash ?? null,
      createdById: input.createdById ?? null,
      mpPreferenceId: input.mpPreferenceId ?? null,
      customerId: bookingHasCustomer(input) ? (input.customerId ?? null) : null,
    },
  });
}

/**
 * Cliente resolvido antes da transação: o cadastro já é protegido pela chave única e
 * não precisa da trava do espaço (consultas a mais lá dentro estouram o tempo da transação).
 */
async function customerIdFor(input: {
  fieldId: string;
  customerPhone: string;
  responsibleName: string;
  source?: "panel" | "public";
}): Promise<string | null> {
  const field = await prisma.field.findUnique({ where: { id: input.fieldId }, select: { venueId: true } });
  if (!field) return null;
  return linkCustomer(prisma, field.venueId, input.customerPhone, input.responsibleName, {
    detectGeneric: (input.source ?? "panel") === "panel",
  });
}

async function withCreateRetries<T>(run: () => Promise<T>): Promise<T> {
  let lastError: unknown;
  for (let attempt = 0; attempt < MAX_RETRIES; attempt++) {
    try {
      return await run();
    } catch (err) {
      lastError = err;
      const msg = err instanceof Error ? err.message : String(err);
      if (FINAL_ERRORS.has(msg)) throw err;
      if (attempt < MAX_RETRIES - 1) {
        await new Promise((r) => setTimeout(r, 30 * (attempt + 1)));
        continue;
      }
    }
  }
  throw lastError instanceof Error ? lastError : new Error("Falha ao criar reserva");
}

/**
 * `cancelledBy` das aulas canceladas porque a turma mudou (espaço, horário, dias, nome). Como o banco guarda
 * uma aula por turma por dia, a aula volta reaproveitando o mesmo registro. Aula cancelada pelo dono ou por
 * fechamento não volta.
 */
export const CLASS_CHANGE_CANCEL = "class_change";

/** Leva a aula cancelada pela mudança na turma para o espaço e horário atuais, com as checagens da criação. */
export async function reviveClassBookingAtomic(
  bookingId: string,
  input: Pick<BookingFields, "fieldId" | "date" | "startMinute" | "endMinute" | "responsibleName" | "customerPhone" | "notes"> & {
    priceCents: number | null;
  },
) {
  if (input.endMinute <= input.startMinute) {
    throw new Error("Horário inválido: fim deve ser depois do início");
  }
  return withCreateRetries(() =>
    prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM "Field" WHERE id = ${input.fieldId} FOR UPDATE`;
      await assertNotClosedInTx(tx, input.fieldId, input.date, input.startMinute, input.endMinute);
      const others = await tx.booking.findMany({
        where: { fieldId: input.fieldId, date: input.date, status: "confirmed", NOT: { id: bookingId } },
        select: { startMinute: true, endMinute: true },
      });
      if (others.some((b) => rangesOverlap(input.startMinute, input.endMinute, b.startMinute, b.endMinute))) {
        throw new SlotError("CONFLICT", input.fieldId);
      }
      const revived = await tx.booking.updateMany({
        where: { id: bookingId, status: "cancelled", cancelledBy: CLASS_CHANGE_CANCEL },
        data: {
          fieldId: input.fieldId,
          startMinute: input.startMinute,
          endMinute: input.endMinute,
          responsibleName: input.responsibleName,
          customerPhone: input.customerPhone,
          notes: input.notes || null,
          priceCents: input.priceCents,
          status: "confirmed",
          cancelledBy: null,
        },
      });
      return revived.count > 0;
    }),
  );
}

export async function createBookingAtomic(input: CreateBookingInput) {
  if (input.endMinute <= input.startMinute) {
    throw new Error("Horário inválido: fim deve ser depois do início");
  }
  const customerId = bookingHasCustomer(input) ? await customerIdFor(input) : null;
  return withCreateRetries(() => prisma.$transaction((tx) => createBookingInTx(tx, { ...input, customerId })));
}

/** Série do mensalista e a primeira marcação: ou as duas são gravadas, ou nenhuma. */
export async function createWeeklySeriesWithFirstBookingAtomic(
  series: Prisma.WeeklySeriesUncheckedCreateInput,
  booking: Omit<CreateBookingInput, "seriesId" | "recurrence">,
) {
  if (booking.endMinute <= booking.startMinute) {
    throw new Error("Horário inválido: fim deve ser depois do início");
  }
  const customerId = await customerIdFor(series);
  return withCreateRetries(() =>
    prisma.$transaction(async (tx) => {
      const created = await tx.weeklySeries.create({ data: { ...series, customerId } });
      await createBookingInTx(tx, { ...booking, recurrence: "weekly", seriesId: created.id, customerId });
      return created;
    }),
  );
}

export type EventInput = {
  name: string;
  responsibleName: string;
  customerPhone: string;
  date: string;
  startMinute: number;
  endMinute: number;
  priceCents: number | null;
  paymentMethod: string;
  notes: string | null;
};

/**
 * Cria (sem `eventId`) ou regrava o evento e uma marcação por espaço, numa transação só:
 * ou o evento entra inteiro, ou nada muda. Espaços travados em ordem, como nas reservas.
 */
export async function saveEventAtomic(input: {
  venueId: string;
  eventId?: string;
  event: EventInput;
  fieldIds: string[];
}) {
  const { event } = input;
  if (event.endMinute <= event.startMinute) {
    throw new Error("Horário inválido: fim deve ser depois do início");
  }
  return withCreateRetries(() =>
    prisma.$transaction(async (tx) => {
      let previousFieldIds: string[] = [];
      if (input.eventId) {
        const current = await tx.venueEvent.findUnique({
          where: { id: input.eventId },
          include: { bookings: { select: { fieldId: true } } },
        });
        if (!current || current.venueId !== input.venueId || current.status !== "confirmed") {
          throw new Error("Evento não encontrado");
        }
        previousFieldIds = current.bookings.map((b) => b.fieldId);
      }
      const fieldIds = [...new Set(input.fieldIds)].sort();
      for (const fieldId of [...new Set([...previousFieldIds, ...fieldIds])].sort()) {
        await tx.$queryRaw`SELECT id FROM "Field" WHERE id = ${fieldId} FOR UPDATE`;
      }

      let saved;
      if (input.eventId) {
        // Regrava as marcações em vez de cancelar: editar o evento não é cancelamento.
        await tx.booking.deleteMany({ where: { eventId: input.eventId } });
        saved = await tx.venueEvent.update({ where: { id: input.eventId }, data: event });
      } else {
        saved = await tx.venueEvent.create({ data: { venueId: input.venueId, ...event } });
      }

      for (const fieldId of fieldIds) {
        await createBookingInTx(tx, {
          fieldId,
          date: event.date,
          startMinute: event.startMinute,
          endMinute: event.endMinute,
          customerName: event.name,
          responsibleName: event.responsibleName,
          customerPhone: event.customerPhone,
          notes: event.notes,
          paymentMethod: event.paymentMethod,
          priceCents: event.priceCents,
          recurrence: "event",
          eventId: saved.id,
        });
      }
      return saved;
    }, LONG_TX),
  );
}

export async function updateBookingAtomic(input: UpdateBookingInput) {
  if (input.endMinute <= input.startMinute) {
    throw new Error("Horário inválido: fim deve ser depois do início");
  }

  const before = await prisma.booking.findUnique({
    where: { id: input.bookingId },
    select: { recurrence: true, eventId: true, classId: true },
  });
  const customerId = before && bookingHasCustomer(before) ? await customerIdFor(input) : null;

  let lastError: unknown;
  for (let attempt = 0; attempt < MAX_RETRIES; attempt++) {
    try {
      return await prisma.$transaction(async (tx) => {
        const current = await tx.booking.findUnique({ where: { id: input.bookingId } });
        if (!current || current.status !== "confirmed") {
          throw new Error("Reserva não encontrada");
        }
        // Espaço de evento só muda pela aba Eventos, senão o evento fica pela metade.
        if (current.eventId) throw new Error("EVENT");

        const lockFieldIds = Array.from(new Set([current.fieldId, input.fieldId])).sort();
        for (const fieldId of lockFieldIds) {
          await tx.$queryRaw`SELECT id FROM "Field" WHERE id = ${fieldId} FOR UPDATE`;
        }

        // Reserva mantida dentro de um fechamento continua editável; só não pode ir para um horário fechado.
        const moved =
          input.fieldId !== current.fieldId ||
          input.startMinute !== current.startMinute ||
          input.endMinute !== current.endMinute;
        if (moved) {
          await assertNotClosedInTx(tx, input.fieldId, current.date, input.startMinute, input.endMinute);
        }

        const existing = await tx.booking.findMany({
          where: {
            fieldId: input.fieldId,
            date: current.date,
            status: "confirmed",
            NOT: { id: input.bookingId },
          },
        });

        const conflict = existing.find((b) =>
          rangesOverlap(input.startMinute, input.endMinute, b.startMinute, b.endMinute),
        );
        if (conflict) {
          throw new Error("CONFLICT");
        }

        return tx.booking.update({
          where: { id: input.bookingId },
          data: {
            fieldId: input.fieldId,
            startMinute: input.startMinute,
            endMinute: input.endMinute,
            customerName: input.customerName || null,
            responsibleName: input.responsibleName,
            customerPhone: input.customerPhone,
            notes: input.notes || null,
            paymentMethod: input.paymentMethod || "unpaid",
            customerId: bookingHasCustomer(current) ? customerId : null,
            ...(input.priceCents !== undefined ? { priceCents: input.priceCents } : {}),
            ...(input.ballRentalCents !== undefined ? { ballRentalCents: input.ballRentalCents } : {}),
            ...(input.sandSport !== undefined ? { sandSport: input.sandSport } : {}),
            ...(input.startMinute !== current.startMinute || input.endMinute !== current.endMinute
              ? { notRealizedAt: null }
              : {}),
          },
        });
      });
    } catch (err) {
      lastError = err;
      const msg = err instanceof Error ? err.message : String(err);
      if (FINAL_ERRORS.has(msg)) throw err;
      if (attempt < MAX_RETRIES - 1) {
        await new Promise((r) => setTimeout(r, 30 * (attempt + 1)));
        continue;
      }
    }
  }
  throw lastError instanceof Error ? lastError : new Error("Falha ao atualizar reserva");
}
