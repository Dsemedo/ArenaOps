"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { prisma } from "./db";
import { requireVenueAccess } from "./auth";
import { isVenueModuleEnabled } from "./venue-modules";
import { saveEventAtomic, SlotError, type EventInput } from "./bookings";
import { ensureWeeklyBookingsForDate } from "./weekly";
import { ensureClassBookingsForDate } from "./classes";
import { ensureDayUseBookingsForDate } from "./day-use";
import { parseBRLToCents } from "./money";
import { requiredValidPhone } from "./validators";
import { isISODate, nowInArenaTimeZone } from "./time";
import { fitsHours, hoursOnDate, outsideHoursMessage, venueWeekHours } from "./venue-hours";

const eventSchema = z.object({
  name: z.string().trim().min(2, "Informe o nome do evento").max(80, "Nome do evento muito longo"),
  responsibleName: z.string().trim().min(2, "Informe o responsável").max(120),
  customerPhone: requiredValidPhone,
  date: z.string().refine(isISODate, "Data inválida"),
  startMinute: z.coerce.number().int().min(0).max(24 * 60),
  endMinute: z.coerce.number().int().min(0).max(24 * 60),
  paymentMethod: z.enum(["unpaid", "pix", "cash", "card", "transfer", "mercadopago"]).default("unpaid"),
  notes: z.string().trim().max(500, "Observações muito longas").optional(),
});

async function assertEventos(slug: string) {
  const access = await requireVenueAccess(slug, "owner");
  if (!(await isVenueModuleEnabled(access.venueId, "eventos"))) {
    return { ok: false as const, error: "Módulo Eventos não está liberado para esta arena" };
  }
  return { ok: true as const, access };
}

async function parseEvent(venueId: string, formData: FormData) {
  const parsed = eventSchema.safeParse({
    name: formData.get("name"),
    responsibleName: formData.get("responsibleName"),
    customerPhone: formData.get("customerPhone") ?? "",
    date: formData.get("date"),
    startMinute: formData.get("startMinute"),
    endMinute: formData.get("endMinute"),
    paymentMethod: formData.get("paymentMethod") || "unpaid",
    notes: formData.get("notes") || undefined,
  });
  if (!parsed.success) {
    return { ok: false as const, error: parsed.error.errors[0]?.message || "Dados inválidos" };
  }
  const data = parsed.data;

  if (data.date < nowInArenaTimeZone().date) {
    return { ok: false as const, error: "Não dá para marcar evento em dia que já passou" };
  }
  if (data.endMinute <= data.startMinute) {
    return { ok: false as const, error: "O fim deve ser depois do início" };
  }
  if (data.startMinute % 15 !== 0 || data.endMinute % 15 !== 0) {
    return { ok: false as const, error: "Horário inválido" };
  }

  const rawPrice = formData.get("price");
  const priceCents = parseBRLToCents(typeof rawPrice === "string" ? rawPrice : "");
  if (priceCents === undefined) {
    return { ok: false as const, error: "Valor inválido — use, por exemplo, 900 ou 1500,50" };
  }

  const venue = await prisma.venue.findUnique({
    where: { id: venueId },
    select: {
      openHour: true,
      closeHour: true,
      weekHours: true,
      fields: { select: { id: true, name: true, active: true } },
    },
  });
  if (!venue) return { ok: false as const, error: "Arena não encontrada" };
  const day = hoursOnDate(venueWeekHours(venue), data.date);
  if (!fitsHours(day, data.startMinute, data.endMinute)) {
    return { ok: false as const, error: outsideHoursMessage(day) };
  }

  const fieldIds = [...new Set(formData.getAll("fieldId").map(String))];
  if (fieldIds.length === 0) return { ok: false as const, error: "Escolha pelo menos um espaço" };
  const activeIds = new Set(venue.fields.filter((f) => f.active).map((f) => f.id));
  if (fieldIds.some((id) => !activeIds.has(id))) return { ok: false as const, error: "Espaço inválido" };

  const event: EventInput = {
    name: data.name,
    responsibleName: data.responsibleName,
    customerPhone: data.customerPhone,
    date: data.date,
    startMinute: data.startMinute,
    endMinute: data.endMinute,
    priceCents,
    paymentMethod: data.paymentMethod,
    notes: data.notes || null,
  };
  return {
    ok: true as const,
    event,
    fieldIds,
    fieldNames: new Map(venue.fields.map((f) => [f.id, f.name])),
  };
}

function saveFailure(err: unknown, fieldNames: Map<string, string>) {
  if (err instanceof SlotError) {
    const name = fieldNames.get(err.fieldId) ?? "Um dos espaços";
    return {
      ok: false as const,
      error:
        err.message === "CLOSED"
          ? `${name} está com a agenda fechada nesse horário`
          : `${name} já está ocupado nesse horário`,
    };
  }
  if (err instanceof Error && err.message === "Evento não encontrado") {
    return { ok: false as const, error: "Evento não encontrado" };
  }
  console.error("Salvar evento falhou:", err);
  return { ok: false as const, error: "Não foi possível salvar o evento. Tente novamente." };
}

/** Cria o evento ocupando os espaços escolhidos. */
export async function createEventAction(slug: string, formData: FormData) {
  const gate = await assertEventos(slug);
  if (!gate.ok) return gate;
  const parsed = await parseEvent(gate.access.venueId, formData);
  if (!parsed.ok) return parsed;

  // Mensalistas e turmas do dia entram antes, para o evento não "roubar" o horário fixo.
  await ensureWeeklyBookingsForDate(gate.access.venueId, parsed.event.date);
  await ensureClassBookingsForDate(gate.access.venueId, parsed.event.date);
  await ensureDayUseBookingsForDate(gate.access.venueId, parsed.event.date);

  try {
    await saveEventAtomic({ venueId: gate.access.venueId, event: parsed.event, fieldIds: parsed.fieldIds });
  } catch (err) {
    return saveFailure(err, parsed.fieldNames);
  }
  revalidatePath(`/a/${slug}/admin`);
  revalidatePath(`/a/${slug}/reservar`);
  return { ok: true as const };
}

/** Edita o evento; os espaços são regravados de uma vez. */
export async function updateEventAction(slug: string, formData: FormData) {
  const gate = await assertEventos(slug);
  if (!gate.ok) return gate;
  const eventId = formData.get("eventId");
  if (typeof eventId !== "string" || !eventId || eventId.length > 40) {
    return { ok: false as const, error: "Evento não encontrado" };
  }
  const parsed = await parseEvent(gate.access.venueId, formData);
  if (!parsed.ok) return parsed;

  await ensureWeeklyBookingsForDate(gate.access.venueId, parsed.event.date);
  await ensureClassBookingsForDate(gate.access.venueId, parsed.event.date);
  await ensureDayUseBookingsForDate(gate.access.venueId, parsed.event.date);

  try {
    await saveEventAtomic({
      venueId: gate.access.venueId,
      eventId,
      event: parsed.event,
      fieldIds: parsed.fieldIds,
    });
  } catch (err) {
    return saveFailure(err, parsed.fieldNames);
  }
  revalidatePath(`/a/${slug}/admin`);
  revalidatePath(`/a/${slug}/reservar`);
  return { ok: true as const };
}

/** Cancela o evento e libera todos os espaços. */
export async function cancelEventAction(slug: string, eventId: unknown) {
  const gate = await assertEventos(slug);
  if (!gate.ok) return gate;
  if (typeof eventId !== "string" || !eventId || eventId.length > 40) {
    return { ok: false as const, error: "Evento não encontrado" };
  }

  const cancelled = await prisma.$transaction(async (tx) => {
    const { count } = await tx.venueEvent.updateMany({
      where: { id: eventId, venueId: gate.access.venueId, status: "confirmed" },
      data: { status: "cancelled" },
    });
    if (count === 0) return false;
    await tx.booking.updateMany({
      where: { eventId, status: "confirmed" },
      data: { status: "cancelled" },
    });
    return true;
  });
  if (!cancelled) return { ok: false as const, error: "Evento não encontrado" };

  revalidatePath(`/a/${slug}/admin`);
  revalidatePath(`/a/${slug}/reservar`);
  return { ok: true as const };
}
