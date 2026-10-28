"use server";

import { revalidatePath } from "next/cache";
import { prisma } from "./db";
import { requireVenueAccess } from "./auth";
import { ensureClassBookingsForDate } from "./classes";
import { isVenueModuleEnabled } from "./venue-modules";
import {
  classStudentSchema,
  createClassGroupSchema,
  updateClassGroupSchema,
} from "./validators";
import { todayISO } from "./time";
import { classHoursError, venueWeekHours } from "./venue-hours";
import { parseBRLToCents } from "./money";
import { classLessonPrice } from "./classes";

const CLASS_PRICE_MAX_CENTS = 1_000_000;

async function assertTurmas(slug: string) {
  const access = await requireVenueAccess(slug, "owner");
  if (!(await isVenueModuleEnabled(access.venueId, "turmas"))) {
    return { ok: false as const, error: "Módulo Turmas não está liberado para esta arena" };
  }
  return { ok: true as const, access };
}

function parseWeekdays(formData: FormData) {
  return formData.getAll("weekday").map(String);
}

function parseCapacity(formData: FormData) {
  const raw = formData.get("capacity");
  if (raw === null || raw === "") return null;
  return raw;
}

function parseFilledSpots(formData: FormData) {
  const raw = formData.get("filledSpots");
  if (raw === null || raw === "") return 0;
  return raw;
}

/** Valor por hora digitado ("50", "62,50"); vazio = a combinar. */
function parseClassPrice(formData: FormData) {
  const raw = formData.get("price");
  const cents = parseBRLToCents(typeof raw === "string" ? raw : "");
  if (cents === undefined || (cents !== null && cents > CLASS_PRICE_MAX_CENTS)) {
    return { ok: false as const, error: "Valor por hora inválido — use, por exemplo, 50 ou 62,50" };
  }
  return { ok: true as const, cents };
}

function validateFilledSpots(capacity: number | null | undefined, filledSpots: number) {
  if (capacity != null && filledSpots > capacity) {
    return "Vagas preenchidas não pode passar da capacidade";
  }
  return null;
}

export async function createClassGroupAction(slug: string, formData: FormData) {
  const gate = await assertTurmas(slug);
  if (!gate.ok) return gate;

  const parsed = createClassGroupSchema.safeParse({
    fieldId: formData.get("fieldId"),
    name: formData.get("name"),
    modality: formData.get("modality"),
    coachName: formData.get("coachName") || undefined,
    coachPhone: formData.get("coachPhone") || undefined,
    capacity: parseCapacity(formData),
    filledSpots: parseFilledSpots(formData),
    weekdays: parseWeekdays(formData),
    startMinute: formData.get("startMinute"),
    endMinute: formData.get("endMinute"),
    notes: formData.get("notes") || undefined,
  });
  if (!parsed.success) {
    return { ok: false as const, error: parsed.error.errors[0]?.message || "Dados inválidos" };
  }

  const data = parsed.data;
  if (data.endMinute <= data.startMinute) {
    return { ok: false as const, error: "Fim deve ser depois do início" };
  }
  const filledError = validateFilledSpots(data.capacity, data.filledSpots);
  if (filledError) return { ok: false as const, error: filledError };
  const price = parseClassPrice(formData);
  if (!price.ok) return price;

  const venue = await prisma.venue.findUnique({
    where: { id: gate.access.venueId },
    include: { fields: { select: { id: true, active: true } } },
  });
  if (!venue) return { ok: false as const, error: "Arena não encontrada" };

  const field = venue.fields.find((f) => f.id === data.fieldId && f.active);
  if (!field) return { ok: false as const, error: "Campo inválido" };

  const hoursError = classHoursError(venueWeekHours(venue), data.weekdays, data.startMinute, data.endMinute);
  if (hoursError) return { ok: false as const, error: hoursError };

  const today = todayISO();
  await prisma.classGroup.create({
    data: {
      venueId: venue.id,
      fieldId: data.fieldId,
      name: data.name.trim(),
      modality: data.modality,
      coachName: data.coachName?.trim() || null,
      coachPhone: data.coachPhone?.trim() || null,
      capacity: data.capacity ?? null,
      filledSpots: data.filledSpots,
      weekdays: data.weekdays,
      startMinute: data.startMinute,
      endMinute: data.endMinute,
      startDate: today,
      endDate: null,
      notes: data.notes?.trim() || null,
      hourlyPriceCents: price.cents,
      active: true,
    },
  });

  await ensureClassBookingsForDate(venue.id, today);
  revalidatePath(`/a/${slug}/admin`);
  return { ok: true as const };
}

export async function updateClassGroupAction(slug: string, formData: FormData) {
  const gate = await assertTurmas(slug);
  if (!gate.ok) return gate;

  const parsed = updateClassGroupSchema.safeParse({
    classId: formData.get("classId"),
    fieldId: formData.get("fieldId"),
    name: formData.get("name"),
    modality: formData.get("modality"),
    coachName: formData.get("coachName") || undefined,
    coachPhone: formData.get("coachPhone") || undefined,
    capacity: parseCapacity(formData),
    filledSpots: parseFilledSpots(formData),
    weekdays: parseWeekdays(formData),
    startMinute: formData.get("startMinute"),
    endMinute: formData.get("endMinute"),
    notes: formData.get("notes") || undefined,
  });
  if (!parsed.success) {
    return { ok: false as const, error: parsed.error.errors[0]?.message || "Dados inválidos" };
  }

  const data = parsed.data;
  if (data.endMinute <= data.startMinute) {
    return { ok: false as const, error: "Fim deve ser depois do início" };
  }
  const filledError = validateFilledSpots(data.capacity, data.filledSpots);
  if (filledError) return { ok: false as const, error: filledError };
  const price = parseClassPrice(formData);
  if (!price.ok) return price;

  const group = await prisma.classGroup.findUnique({ where: { id: data.classId } });
  if (!group || !group.active || group.venueId !== gate.access.venueId) {
    return { ok: false as const, error: "Turma não encontrada" };
  }

  const venue = await prisma.venue.findUnique({
    where: { id: gate.access.venueId },
    include: { fields: { select: { id: true, active: true } } },
  });
  if (!venue) return { ok: false as const, error: "Arena não encontrada" };

  const field = venue.fields.find((f) => f.id === data.fieldId);
  if (!field) return { ok: false as const, error: "Campo inválido" };

  const hoursError = classHoursError(venueWeekHours(venue), data.weekdays, data.startMinute, data.endMinute);
  if (hoursError) return { ok: false as const, error: hoursError };

  const today = todayISO();
  const scheduleChanged =
    data.fieldId !== group.fieldId ||
    data.startMinute !== group.startMinute ||
    data.endMinute !== group.endMinute ||
    data.weekdays.slice().sort().join() !== group.weekdays.slice().sort().join() ||
    data.name.trim() !== group.name ||
    (data.coachPhone?.trim() || null) !== group.coachPhone;

  await prisma.classGroup.update({
    where: { id: group.id },
    data: {
      fieldId: data.fieldId,
      name: data.name.trim(),
      modality: data.modality,
      coachName: data.coachName?.trim() || null,
      coachPhone: data.coachPhone?.trim() || null,
      capacity: data.capacity ?? null,
      filledSpots: data.filledSpots,
      weekdays: data.weekdays,
      startMinute: data.startMinute,
      endMinute: data.endMinute,
      notes: data.notes?.trim() || null,
      hourlyPriceCents: price.cents,
    },
  });

  if (scheduleChanged) {
    await prisma.booking.updateMany({
      where: {
        classId: group.id,
        date: { gte: today },
        status: "confirmed",
      },
      data: { status: "cancelled" },
    });
    await ensureClassBookingsForDate(venue.id, today);
  } else if (price.cents !== group.hourlyPriceCents) {
    // Só o valor mudou: as aulas futuras já criadas passam a valer o novo; as passadas ficam como foram.
    await prisma.booking.updateMany({
      where: { classId: group.id, date: { gte: today }, status: "confirmed" },
      data: { priceCents: classLessonPrice(price.cents, data.startMinute, data.endMinute) },
    });
  }

  revalidatePath(`/a/${slug}/admin`);
  return { ok: true as const };
}

export async function endClassGroupAction(slug: string, classId: string) {
  const gate = await assertTurmas(slug);
  if (!gate.ok) return gate;

  if (typeof classId !== "string" || !classId) {
    return { ok: false as const, error: "Turma não encontrada" };
  }

  const group = await prisma.classGroup.findUnique({ where: { id: classId } });
  if (!group || group.venueId !== gate.access.venueId) {
    return { ok: false as const, error: "Turma não encontrada" };
  }

  const today = todayISO();
  await prisma.classGroup.update({
    where: { id: classId },
    data: { active: false, endDate: today },
  });
  await prisma.booking.updateMany({
    where: { classId, date: { gte: today }, status: "confirmed" },
    data: { status: "cancelled" },
  });

  revalidatePath(`/a/${slug}/admin`);
  return { ok: true as const };
}

export async function addClassStudentAction(slug: string, formData: FormData) {
  const gate = await assertTurmas(slug);
  if (!gate.ok) return gate;

  const parsed = classStudentSchema.safeParse({
    classId: formData.get("classId"),
    name: formData.get("name") || undefined,
    phone: formData.get("phone") || undefined,
  });
  if (!parsed.success) {
    return { ok: false as const, error: parsed.error.errors[0]?.message || "Dados inválidos" };
  }

  const group = await prisma.classGroup.findUnique({
    where: { id: parsed.data.classId },
  });
  if (!group || !group.active || group.venueId !== gate.access.venueId) {
    return { ok: false as const, error: "Turma não encontrada" };
  }

  await prisma.classStudent.create({
    data: {
      classId: group.id,
      name: parsed.data.name.trim(),
      phone: parsed.data.phone.trim(),
    },
  });

  revalidatePath(`/a/${slug}/admin`);
  return { ok: true as const };
}

export async function removeClassStudentAction(slug: string, studentId: string) {
  const gate = await assertTurmas(slug);
  if (!gate.ok) return gate;

  if (typeof studentId !== "string" || !studentId) {
    return { ok: false as const, error: "Aluno não encontrado" };
  }

  const student = await prisma.classStudent.findUnique({
    where: { id: studentId },
    include: { class: { select: { venueId: true } } },
  });
  if (!student || student.class.venueId !== gate.access.venueId) {
    return { ok: false as const, error: "Aluno não encontrado" };
  }

  await prisma.classStudent.delete({ where: { id: studentId } });
  revalidatePath(`/a/${slug}/admin`);
  return { ok: true as const };
}
