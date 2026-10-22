"use server";

import type { Prisma } from "@prisma/client";
import { revalidatePath } from "next/cache";
import { differenceInCalendarDays, parseISO } from "date-fns";
import { prisma } from "./db";
import { requireVenueAccess } from "./auth";
import { LONG_TX } from "./bookings";
import { CLOSURE_MAX_DAYS, CLOSURE_REASON_MAX, closureRange } from "./closures";
import { hasEnded, isISODate, nowInArenaTimeZone, rangesOverlap } from "./time";

export type ClosureAffectedBooking = {
  id: string;
  date: string;
  startMinute: number;
  endMinute: number;
  fieldName: string;
  responsibleName: string;
  customerPhone: string;
  recurrence: string;
  source: string;
  /** Marcação de evento: cancelar junto cancela o evento inteiro */
  eventId: string | null;
  eventName: string | null;
};

type ClosureInput = {
  startDate: string;
  endDate: string;
  startMinute: number | null;
  endMinute: number | null;
  /** Vazio = todos os espaços */
  fieldIds: string[];
  reason: string | null;
};

type Fail = { ok: false; error: string };

const TIME_RE = /^([01]\d|2[0-3]):([0-5]\d)$|^24:00$/;

function parseTime(raw: FormDataEntryValue | null): number | null {
  if (typeof raw !== "string" || !TIME_RE.test(raw)) return null;
  const [h, m] = raw.split(":").map(Number);
  const minute = h * 60 + m;
  return minute % 15 === 0 ? minute : null;
}

async function parseClosure(
  venueId: string,
  formData: FormData,
): Promise<{ ok: true; data: ClosureInput; fieldNames: Map<string, string>; targetFieldIds: string[] } | Fail> {
  const startDate = String(formData.get("startDate") ?? "");
  const endDate = String(formData.get("endDate") ?? "") || startDate;
  if (!isISODate(startDate) || !isISODate(endDate)) return { ok: false, error: "Data inválida" };

  const today = nowInArenaTimeZone().date;
  if (startDate < today) return { ok: false, error: "Não dá para fechar dias que já passaram" };
  if (endDate < startDate) return { ok: false, error: "A data final deve ser igual ou depois da inicial" };
  if (differenceInCalendarDays(parseISO(endDate), parseISO(startDate)) + 1 > CLOSURE_MAX_DAYS) {
    return { ok: false, error: `Feche no máximo ${CLOSURE_MAX_DAYS} dias de uma vez` };
  }

  let startMinute: number | null = null;
  let endMinute: number | null = null;
  if (formData.get("allDay") !== "on") {
    startMinute = parseTime(formData.get("startTime"));
    endMinute = parseTime(formData.get("endTime"));
    if (startMinute === null || endMinute === null) return { ok: false, error: "Horário inválido" };
    if (endMinute <= startMinute) return { ok: false, error: "O fim deve ser depois do início" };
  }

  const fields = await prisma.field.findMany({
    where: { venueId },
    select: { id: true, name: true },
  });
  const fieldNames = new Map(fields.map((f) => [f.id, f.name]));
  let fieldIds: string[] = [];
  if (formData.get("allFields") !== "on") {
    fieldIds = [...new Set(formData.getAll("fieldId").map(String))];
    if (fieldIds.length === 0) return { ok: false, error: "Escolha pelo menos um espaço" };
    if (fieldIds.some((id) => !fieldNames.has(id))) return { ok: false, error: "Espaço inválido" };
  }

  const rawReason = formData.get("reason");
  const reason = typeof rawReason === "string" ? rawReason.trim().replace(/\s+/g, " ") : "";
  if (reason.length > CLOSURE_REASON_MAX) {
    return { ok: false, error: `Motivo muito longo — até ${CLOSURE_REASON_MAX} caracteres` };
  }

  return {
    ok: true,
    data: { startDate, endDate, startMinute, endMinute, fieldIds, reason: reason || null },
    fieldNames,
    targetFieldIds: fieldIds.length > 0 ? fieldIds : fields.map((f) => f.id),
  };
}

/** Reservas confirmadas que caem no fechamento e ainda não aconteceram. */
async function findAffected(
  db: Prisma.TransactionClient,
  data: ClosureInput,
  targetFieldIds: string[],
  fieldNames: Map<string, string>,
): Promise<ClosureAffectedBooking[]> {
  const range = closureRange(data);
  const now = nowInArenaTimeZone();
  const rows = await db.booking.findMany({
    where: {
      fieldId: { in: targetFieldIds },
      date: { gte: data.startDate, lte: data.endDate },
      status: "confirmed",
    },
    orderBy: [{ date: "asc" }, { startMinute: "asc" }],
    select: {
      id: true,
      fieldId: true,
      date: true,
      startMinute: true,
      endMinute: true,
      responsibleName: true,
      customerPhone: true,
      customerName: true,
      recurrence: true,
      source: true,
      eventId: true,
    },
  });
  return rows
    .filter(
      (b) =>
        rangesOverlap(b.startMinute, b.endMinute, range.startMinute, range.endMinute) &&
        !hasEnded(b.date, b.endMinute, now),
    )
    .map((b) => ({
      id: b.id,
      date: b.date,
      startMinute: b.startMinute,
      endMinute: b.endMinute,
      fieldName: fieldNames.get(b.fieldId) ?? "Espaço",
      responsibleName: b.responsibleName,
      customerPhone: b.customerPhone,
      recurrence: b.recurrence,
      source: b.source,
      eventId: b.eventId,
      eventName: b.eventId ? b.customerName : null,
    }));
}

/** Mostra o que o fechamento atinge antes de gravar. Não altera nada. */
export async function previewClosureAction(slug: string, formData: FormData) {
  const access = await requireVenueAccess(slug, "owner");
  const parsed = await parseClosure(access.venueId, formData);
  if (!parsed.ok) return parsed;
  const affected = await findAffected(prisma, parsed.data, parsed.targetFieldIds, parsed.fieldNames);
  return { ok: true as const, affected };
}

/**
 * Grava o fechamento. `seenBookingId` são as reservas que o dono viu na pré-visualização;
 * se apareceu outra no meio do caminho, pede para revisar em vez de decidir por ele.
 */
export async function createClosureAction(slug: string, formData: FormData) {
  const access = await requireVenueAccess(slug, "owner");
  const parsed = await parseClosure(access.venueId, formData);
  if (!parsed.ok) return parsed;

  const seen = new Set(formData.getAll("seenBookingId").map(String));
  const cancelAffected = formData.get("cancelAffected") === "on";
  const { data, targetFieldIds, fieldNames } = parsed;

  try {
    const cancelled = await prisma.$transaction(async (tx) => {
      // Mesma trava das reservas: ninguém marca nesses espaços enquanto o fechamento é gravado.
      for (const fieldId of [...targetFieldIds].sort()) {
        await tx.$queryRaw`SELECT id FROM "Field" WHERE id = ${fieldId} FOR UPDATE`;
      }
      const affected = await findAffected(tx, data, targetFieldIds, fieldNames);
      if (affected.some((b) => !seen.has(b.id))) throw new Error("REVIEW");

      if (cancelAffected && affected.length > 0) {
        await tx.booking.updateMany({
          where: { id: { in: affected.map((b) => b.id) }, status: "confirmed" },
          data: { status: "cancelled", cancelledBy: "arena" },
        });
        // Evento não fica pela metade: cancela também os outros espaços dele.
        const eventIds = [...new Set(affected.flatMap((b) => (b.eventId ? [b.eventId] : [])))];
        if (eventIds.length > 0) {
          await tx.booking.updateMany({
            where: { eventId: { in: eventIds }, status: "confirmed" },
            data: { status: "cancelled", cancelledBy: "arena" },
          });
          await tx.venueEvent.updateMany({
            where: { id: { in: eventIds }, venueId: access.venueId },
            data: { status: "cancelled" },
          });
        }
      }
      await tx.venueClosure.create({ data: { venueId: access.venueId, ...data } });
      return cancelAffected ? affected.length : 0;
    }, LONG_TX);

    revalidatePath(`/a/${slug}/admin`);
    revalidatePath(`/a/${slug}/reservar`);
    return { ok: true as const, cancelled };
  } catch (err) {
    if (err instanceof Error && err.message === "REVIEW") {
      return {
        ok: false as const,
        review: true,
        error: "Entrou uma reserva nova nesse período. Revise a lista antes de fechar.",
      };
    }
    console.error("Fechamento de agenda falhou:", err);
    return { ok: false as const, error: "Não foi possível fechar a agenda. Tente novamente." };
  }
}

/** Reabre os horários. Reservas canceladas no fechamento não voltam. */
export async function deleteClosureAction(slug: string, closureId: unknown) {
  const access = await requireVenueAccess(slug, "owner");
  if (typeof closureId !== "string" || !closureId || closureId.length > 40) {
    return { ok: false as const, error: "Fechamento não encontrado" };
  }
  const { count } = await prisma.venueClosure.deleteMany({
    where: { id: closureId, venueId: access.venueId },
  });
  if (count === 0) return { ok: false as const, error: "Fechamento não encontrado" };

  revalidatePath(`/a/${slug}/admin`);
  revalidatePath(`/a/${slug}/reservar`);
  return { ok: true as const };
}
