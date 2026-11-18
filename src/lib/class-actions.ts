"use server";

import { revalidatePath } from "next/cache";
import { prisma } from "./db";
import { requireVenueAccess } from "./auth";
import { CLASS_CHANGE_CANCEL, ensureClassBookingsForDate } from "./classes";
import {
  findClassSlotConflicts,
  hasConflicts,
  type ClassSlotConflictDTO,
  type ClassSwapOffer,
} from "./class-conflicts";
import { isVenueModuleEnabled } from "./venue-modules";
import {
  classEnrollmentSchema,
  classGraceDaysSchema,
  classPaymentSchema,
  classStudentSchema,
  coachSchema,
  createClassGroupSchema,
  updateClassGroupSchema,
} from "./validators";
import { nowInArenaTimeZone, todayISO } from "./time";
import { classHoursError, venueWeekHours } from "./venue-hours";
import { formatBRL, parseBRLToCents } from "./money";
import { classLessonPrice } from "./classes";
import {
  buildInstallmentSchedule,
  CANCEL_FEE_REASON_MAX,
  coveredPeriod,
  dayOfISO,
  isClassBilling,
  isCourtesy,
  isStudentPaymentMethod,
  settleClassPayment,
} from "./class-billing";
import { linkCustomer } from "./customer-link";
import { findCoachByName, resolveClassCoach } from "./coaches";
import type { VenueRole } from "./auth";
import type { Prisma } from "@prisma/client";

const CLASS_PRICE_MAX_CENTS = 1_000_000;
const STUDENT_PRICE_MAX_CENTS = 5_000_000;

async function assertTurmas(slug: string, minimum: VenueRole = "owner") {
  const access = await requireVenueAccess(slug, minimum);
  if (!(await isVenueModuleEnabled(access.venueId, "turmas"))) {
    return { ok: false as const, error: "Módulo Turmas não está liberado para esta arena" };
  }
  return { ok: true as const, access };
}

function parseBilling(formData: FormData) {
  const raw = formData.get("billing");
  return isClassBilling(raw) ? raw : "coach";
}

/** Turma passou a ser cobrada pela arena: os alunos com telefone viram clientes. */
async function linkClassStudents(classId: string, venueId: string) {
  const students = await prisma.classStudent.findMany({
    where: { classId, active: true, customerId: null },
    select: { id: true, name: true, phone: true },
  });
  for (const s of students) {
    const customerId = await linkCustomer(prisma, venueId, s.phone, s.name, { detectGeneric: true });
    if (customerId) await prisma.classStudent.update({ where: { id: s.id }, data: { customerId } });
  }
}

/** Valor do plano ("150", "1.200,50"); obrigatório e maior que zero. */
function parseStudentPrice(formData: FormData, field = "price") {
  const raw = formData.get(field);
  const cents = parseBRLToCents(typeof raw === "string" ? raw : "");
  if (typeof cents !== "number" || cents <= 0 || cents > STUDENT_PRICE_MAX_CENTS) {
    return { ok: false as const, error: "Valor inválido — use, por exemplo, 150 ou 1.200,50" };
  }
  return { ok: true as const, cents };
}

function parseEnrollment(formData: FormData) {
  const parsed = classEnrollmentSchema.safeParse({
    name: formData.get("name"),
    phone: formData.get("phone") || undefined,
    planMonths: formData.get("planMonths") ?? undefined,
    paymentMethod: formData.get("paymentMethod"),
    nextDueDate: formData.get("nextDueDate") ?? undefined,
    installmentCount: formData.get("installmentCount") || undefined,
    notes: formData.get("notes") ?? undefined,
  });
  if (!parsed.success) {
    return { ok: false as const, error: parsed.error.errors[0]?.message || "Dados inválidos" };
  }
  const d = parsed.data;
  if (isCourtesy(d.paymentMethod)) {
    return {
      ok: true as const,
      data: {
        ...d,
        planMonths: null,
        nextDueDate: null,
        dueDay: null,
        priceCents: null,
        installmentCount: 1 as const,
        periodStart: null as string | null,
      },
    };
  }
  const price = parseStudentPrice(formData);
  if (!price.ok) return price;
  const planMonths = d.planMonths!;
  const installmentCount = planMonths === 1 ? 1 : d.installmentCount;
  const periodStart = d.nextDueDate!;
  const dueDay = dayOfISO(periodStart);
  // Parcelado: o vencimento da matrícula vira o fim da cobertura; as parcelas têm datas próprias.
  const nextDueDate =
    installmentCount > 1 ? coveredPeriod(periodStart, planMonths, dueDay).periodEnd : periodStart;
  return {
    ok: true as const,
    data: {
      ...d,
      planMonths,
      nextDueDate,
      dueDay,
      priceCents: price.cents,
      installmentCount,
      periodStart: installmentCount > 1 ? periodStart : null,
    },
  };
}

type Tx = Prisma.TransactionClient;

async function replaceInstallmentSchedule(
  tx: Tx,
  input: {
    venueId: string;
    studentId: string;
    periodStart: string;
    planMonths: number;
    dueDay: number;
    priceCents: number;
    count: number;
  },
) {
  const existingCycle = await tx.classPlanInstallment.findMany({
    where: {
      studentId: input.studentId,
      periodStart: input.periodStart,
      status: { in: ["expected", "received"] },
    },
    orderBy: { sequence: "asc" },
  });

  if (input.count > 1 && existingCycle.length === input.count) {
    const schedule = buildInstallmentSchedule({
      periodStart: input.periodStart,
      planMonths: input.planMonths,
      dueDay: input.dueDay,
      priceCents: input.priceCents,
      count: input.count,
    });
    const sameTerms =
      existingCycle[0]?.periodEnd === schedule.periodEnd &&
      existingCycle.every(
        (row, idx) =>
          row.sequence === schedule.installments[idx]?.sequence &&
          row.dueOn === schedule.installments[idx]?.dueOn &&
          row.amountCents === schedule.installments[idx]?.amountCents,
      );
    // Só nome, telefone, forma de pagamento ou observação mudaram: mantém o cronograma intacto.
    if (sameTerms) return { ok: true as const };
  }

  const openAny = await tx.classPlanInstallment.findMany({
    where: { studentId: input.studentId, status: "expected" },
    select: { periodStart: true },
  });
  if (openAny.length > 0) {
    const openCycleStarts = [...new Set(openAny.map((i) => i.periodStart))];
    const receivedInOpenCycles = await tx.classPlanInstallment.count({
      where: {
        studentId: input.studentId,
        periodStart: { in: openCycleStarts },
        status: "received",
      },
    });
    if (receivedInOpenCycles > 0) {
      return {
        ok: false as const,
        error: "Há parcelas em andamento neste plano; conclua ou encerre antes de mudar o parcelamento",
      };
    }
  }

  if (input.count <= 1) {
    // Volta para à vista: cancela o que ainda não caiu.
    if (openAny.length > 0) {
      await tx.classPlanInstallment.updateMany({
        where: { studentId: input.studentId, status: "expected" },
        data: { status: "cancelled", cancelledAt: new Date(), cancelReason: "Matrícula alterada" },
      });
    }
    return { ok: true as const };
  }

  const receivedSameCycle = await tx.classPlanInstallment.count({
    where: { studentId: input.studentId, periodStart: input.periodStart, status: "received" },
  });
  if (receivedSameCycle > 0) {
    return {
      ok: false as const,
      error: "Já há parcelas recebidas neste ciclo. Para renovar, use a data de início do próximo ciclo.",
    };
  }

  // Só esperadas (ainda sem caixa): apaga e recria — soft-cancel conflitaria com o índice único do ciclo.
  await tx.classPlanInstallment.deleteMany({
    where: { studentId: input.studentId, status: "expected" },
  });
  // Ciclo antigo cancelado/refeito na mesma data: remove sobras canceladas desse periodStart.
  await tx.classPlanInstallment.deleteMany({
    where: { studentId: input.studentId, periodStart: input.periodStart, status: "cancelled" },
  });

  const schedule = buildInstallmentSchedule({
    periodStart: input.periodStart,
    planMonths: input.planMonths,
    dueDay: input.dueDay,
    priceCents: input.priceCents,
    count: input.count,
  });
  await tx.classPlanInstallment.createMany({
    data: schedule.installments.map((row) => ({
      venueId: input.venueId,
      studentId: input.studentId,
      periodStart: schedule.periodStart,
      periodEnd: schedule.periodEnd,
      sequence: row.sequence,
      dueOn: row.dueOn,
      amountCents: row.amountCents,
      status: "expected",
    })),
  });
  return { ok: true as const };
}

/** Aluno da arena logada, com a turma; null se não existir ou for de outra arena. */
async function studentOfVenue(studentId: unknown, venueId: string) {
  if (typeof studentId !== "string" || !studentId || studentId.length > 64) return null;
  const student = await prisma.classStudent.findUnique({
    where: { id: studentId },
    include: { class: { select: { id: true, venueId: true, billing: true, active: true, name: true } } },
  });
  if (!student || student.class.venueId !== venueId) return null;
  return student;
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
    include: { fields: { select: { id: true, active: true, name: true } } },
  });
  if (!venue) return { ok: false as const, error: "Arena não encontrada" };

  const field = venue.fields.find((f) => f.id === data.fieldId && f.active);
  if (!field) return { ok: false as const, error: "Campo inválido" };

  const hoursError = classHoursError(venueWeekHours(venue), data.weekdays, data.startMinute, data.endMinute);
  if (hoursError) return { ok: false as const, error: hoursError };

  const coach = await resolveClassCoach(venue.id, formData);
  if (!coach.ok) return coach;

  const today = todayISO();
  if (formData.get("confirmConflicts") !== "true") {
    const conflicts = await findClassSlotConflicts({
      venueId: venue.id,
      fieldId: data.fieldId,
      weekdays: data.weekdays,
      startMinute: data.startMinute,
      endMinute: data.endMinute,
      excludeClassIds: [],
      today,
    });
    if (hasConflicts(conflicts)) {
      const fieldName = venue.fields.find((f) => f.id === data.fieldId)?.name ?? "Campo";
      const conflict: ClassSlotConflictDTO = { fieldName, fromFieldName: null, ...conflicts, swap: null };
      return { ok: false as const, error: `${fieldName} já está ocupada em alguns desses horários.`, conflict };
    }
  }

  await prisma.classGroup.create({
    data: {
      venueId: venue.id,
      fieldId: data.fieldId,
      name: data.name.trim(),
      modality: data.modality,
      coachId: coach.coach?.id ?? null,
      coachName: coach.coach?.name ?? null,
      coachPhone: coach.coach?.phone ?? null,
      capacity: data.capacity ?? null,
      filledSpots: data.filledSpots,
      weekdays: data.weekdays,
      startMinute: data.startMinute,
      endMinute: data.endMinute,
      startDate: today,
      endDate: null,
      notes: data.notes?.trim() || null,
      hourlyPriceCents: price.cents,
      billing: parseBilling(formData),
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
    include: { fields: { select: { id: true, active: true, name: true } } },
  });
  if (!venue) return { ok: false as const, error: "Arena não encontrada" };

  const field = venue.fields.find((f) => f.id === data.fieldId);
  if (!field) return { ok: false as const, error: "Campo inválido" };

  const hoursError = classHoursError(venueWeekHours(venue), data.weekdays, data.startMinute, data.endMinute);
  if (hoursError) return { ok: false as const, error: hoursError };

  const coach = await resolveClassCoach(venue.id, formData);
  if (!coach.ok) return coach;
  const coachPhone = coach.coach?.phone ?? null;

  const today = todayISO();
  const slotChanged =
    data.fieldId !== group.fieldId ||
    data.startMinute !== group.startMinute ||
    data.endMinute !== group.endMinute ||
    data.weekdays.slice().sort().join() !== group.weekdays.slice().sort().join();

  // Espaço ocupado nos dias da turma: avisa antes; com outra turma no caminho, oferece trocar as duas de espaço.
  let swapClassId: string | null = null;
  if (slotChanged && formData.get("confirmConflicts") !== "true") {
    const conflicts = await findClassSlotConflicts({
      venueId: venue.id,
      fieldId: data.fieldId,
      weekdays: data.weekdays,
      startMinute: data.startMinute,
      endMinute: data.endMinute,
      excludeClassIds: [group.id],
      today,
    });
    if (hasConflicts(conflicts)) {
      const fieldName = (id: string) => venue.fields.find((f) => f.id === id)?.name ?? "Campo";
      const other = conflicts.classes.length === 1 ? conflicts.classes[0] : null;
      let swap: ClassSwapOffer | null = null;
      if (other && data.fieldId !== group.fieldId && conflicts.series.length === 0 && conflicts.bookings.length === 0) {
        const otherGroup = await prisma.classGroup.findUnique({
          where: { id: other.id },
          select: { id: true, weekdays: true, startMinute: true, endMinute: true },
        });
        const back = otherGroup
          ? await findClassSlotConflicts({
              venueId: venue.id,
              fieldId: group.fieldId,
              weekdays: otherGroup.weekdays,
              startMinute: otherGroup.startMinute,
              endMinute: otherGroup.endMinute,
              excludeClassIds: [group.id, otherGroup.id],
              today,
            })
          : null;
        swap = {
          classId: other.id,
          className: other.name,
          toFieldName: fieldName(group.fieldId),
          blockedBy: back && hasConflicts(back)
            ? [...back.classes, ...back.series, ...back.bookings].map((c) => c.name).slice(0, 3)
            : null,
        };
      }
      const wantsSwap = formData.get("swapWith");
      if (swap && !swap.blockedBy && wantsSwap === swap.classId) {
        swapClassId = swap.classId;
      } else {
        const conflict: ClassSlotConflictDTO = {
          fieldName: fieldName(data.fieldId),
          fromFieldName: fieldName(group.fieldId),
          ...conflicts,
          swap,
        };
        return { ok: false as const, error: `${conflict.fieldName} já está ocupada em alguns desses horários.`, conflict };
      }
    }
  }

  const scheduleChanged =
    data.fieldId !== group.fieldId ||
    data.startMinute !== group.startMinute ||
    data.endMinute !== group.endMinute ||
    data.weekdays.slice().sort().join() !== group.weekdays.slice().sort().join() ||
    data.name.trim() !== group.name ||
    coachPhone !== group.coachPhone;

  const billing = parseBilling(formData);
  const activeStudentsCount =
    billing === "venue"
      ? await prisma.classStudent.count({ where: { classId: group.id, active: true } })
      : data.filledSpots;
  if (data.capacity != null && activeStudentsCount > data.capacity) {
    return {
      ok: false as const,
      error:
        billing === "venue"
          ? `A turma já tem ${activeStudentsCount} ${activeStudentsCount === 1 ? "aluno matriculado" : "alunos matriculados"} (maior que a capacidade informada)`
          : "Vagas preenchidas não pode passar da capacidade",
    };
  }

  const updateGroup = prisma.classGroup.update({
    where: { id: group.id },
    data: {
      fieldId: data.fieldId,
      name: data.name.trim(),
      modality: data.modality,
      coachId: coach.coach?.id ?? null,
      coachName: coach.coach?.name ?? null,
      coachPhone,
      capacity: data.capacity ?? null,
      filledSpots: billing === "venue" ? activeStudentsCount : data.filledSpots,
      weekdays: data.weekdays,
      startMinute: data.startMinute,
      endMinute: data.endMinute,
      notes: data.notes?.trim() || null,
      hourlyPriceCents: price.cents,
      billing,
    },
  });
  if (swapClassId) {
    await prisma.$transaction([
      updateGroup,
      prisma.classGroup.update({ where: { id: swapClassId }, data: { fieldId: group.fieldId } }),
    ]);
  } else {
    await updateGroup;
  }
  if (billing === "venue" && group.billing !== "venue") {
    await linkClassStudents(group.id, group.venueId);
  }

  const now = nowInArenaTimeZone();
  const upcomingFilter = {
    status: "confirmed",
    paymentStatus: { not: "paid" },
    OR: [
      { date: { gt: now.date } },
      { date: now.date, endMinute: { gt: now.minute } },
    ],
  };

  if (scheduleChanged || swapClassId) {
    // As aulas futuras voltam no espaço/horário novos ao abrir cada dia; aulas já concluídas ou pagas hoje são preservadas.
    await prisma.booking.updateMany({
      where: {
        classId: { in: swapClassId ? [group.id, swapClassId] : [group.id] },
        ...upcomingFilter,
      },
      data: { status: "cancelled", cancelledBy: CLASS_CHANGE_CANCEL },
    });
    await ensureClassBookingsForDate(venue.id, now.date);
  } else if (price.cents !== group.hourlyPriceCents) {
    // Só o valor mudou: as aulas futuras já criadas passam a valer o novo; as passadas ficam como foram.
    await prisma.booking.updateMany({
      where: { classId: group.id, ...upcomingFilter },
      data: { priceCents: classLessonPrice(price.cents, data.startMinute, data.endMinute) },
    });
  }

  revalidatePath(`/a/${slug}/admin`);
  return { ok: true as const, swappedWith: swapClassId };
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

  const now = nowInArenaTimeZone();
  const today = now.date;
  await prisma.$transaction([
    prisma.classGroup.update({
      where: { id: classId },
      data: { active: false, endDate: today },
    }),
    prisma.classPlanInstallment.updateMany({
      where: { student: { classId }, status: "expected" },
      data: { status: "cancelled", cancelledAt: new Date(), cancelReason: "Turma encerrada" },
    }),
    prisma.classStudent.updateMany({
      where: { classId, active: true },
      data: { active: false, endedOn: today },
    }),
    prisma.booking.updateMany({
      where: {
        classId,
        status: "confirmed",
        paymentStatus: { not: "paid" },
        OR: [
          { date: { gt: today } },
          { date: today, endMinute: { gt: now.minute } },
        ],
      },
      data: { status: "cancelled" },
    }),
  ]);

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

  if (group.capacity !== null) {
    const enrolledCount = await prisma.classStudent.count({
      where: { classId: group.id, active: true },
    });
    if (enrolledCount >= group.capacity) {
      return {
        ok: false as const,
        error: `Esta turma já atingiu a capacidade máxima (${group.capacity} ${group.capacity === 1 ? "vaga" : "vagas"})`,
      };
    }
  }

  if (group.billing === "venue") {
    const enrollment = parseEnrollment(formData);
    if (!enrollment.ok) return enrollment;
    const e = enrollment.data;
    const customerId = await linkCustomer(prisma, group.venueId, e.phone, e.name, { detectGeneric: true });
    try {
      await prisma.$transaction(async (tx) => {
        const student = await tx.classStudent.create({
          data: {
            classId: group.id,
            name: e.name,
            phone: e.phone.trim(),
            customerId,
            planMonths: e.planMonths,
            priceCents: e.priceCents,
            paymentMethod: e.paymentMethod,
            dueDay: e.dueDay,
            nextDueDate: e.nextDueDate,
            notes: e.notes || null,
          },
        });
        if (e.periodStart && e.planMonths && e.priceCents && e.dueDay && e.installmentCount > 1) {
          const schedule = await replaceInstallmentSchedule(tx, {
            venueId: group.venueId,
            studentId: student.id,
            periodStart: e.periodStart,
            planMonths: e.planMonths,
            dueDay: e.dueDay,
            priceCents: e.priceCents,
            count: e.installmentCount,
          });
          if (!schedule.ok) throw new Error(schedule.error);
        }
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : "Não foi possível matricular";
      if (message.includes("parcelas")) return { ok: false as const, error: message };
      throw err;
    }
  } else {
    await prisma.classStudent.create({
      data: {
        classId: group.id,
        name: parsed.data.name.trim(),
        phone: parsed.data.phone.trim(),
      },
    });
  }

  revalidatePath(`/a/${slug}/admin`);
  return { ok: true as const };
}

/** Dono altera a matrícula: plano, valor, forma e o próximo vencimento (ajuste manual). */
export async function updateClassStudentAction(slug: string, formData: FormData) {
  const gate = await assertTurmas(slug);
  if (!gate.ok) return gate;

  const student = await studentOfVenue(formData.get("studentId"), gate.access.venueId);
  if (!student || !student.active) return { ok: false as const, error: "Aluno não encontrado" };
  if (student.class.billing !== "venue") {
    return { ok: false as const, error: "Esta turma é do professor: não tem mensalidade" };
  }

  const enrollment = parseEnrollment(formData);
  if (!enrollment.ok) return enrollment;
  const e = enrollment.data;
  const customerId = await linkCustomer(prisma, gate.access.venueId, e.phone, e.name, { detectGeneric: true });
  try {
    await prisma.$transaction(async (tx) => {
      await tx.classStudent.update({
        where: { id: student.id },
        data: {
          name: e.name,
          phone: e.phone.trim(),
          customerId,
          planMonths: e.planMonths,
          priceCents: e.priceCents,
          paymentMethod: e.paymentMethod,
          dueDay: e.dueDay,
          nextDueDate: e.nextDueDate,
          notes: e.notes || null,
        },
      });
      if (isCourtesy(e.paymentMethod) || !e.planMonths || !e.priceCents || !e.dueDay) {
        await tx.classPlanInstallment.updateMany({
          where: { studentId: student.id, status: "expected" },
          data: { status: "cancelled", cancelledAt: new Date(), cancelReason: "Matrícula alterada" },
        });
        return;
      }
      const schedule = await replaceInstallmentSchedule(tx, {
        venueId: gate.access.venueId,
        studentId: student.id,
        periodStart: e.periodStart ?? e.nextDueDate!,
        planMonths: e.planMonths,
        dueDay: e.dueDay,
        priceCents: e.priceCents,
        count: e.installmentCount,
      });
      if (!schedule.ok) throw new Error(schedule.error);
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Não foi possível salvar a matrícula";
    if (message.includes("parcelas")) return { ok: false as const, error: message };
    throw err;
  }

  revalidatePath(`/a/${slug}/admin`);
  return { ok: true as const };
}

/** Sem pagamentos: apaga. Com pagamentos: encerra a matrícula e mantém o histórico. */
export async function removeClassStudentAction(slug: string, studentId: string, formData?: FormData) {
  const gate = await assertTurmas(slug);
  if (!gate.ok) return gate;

  const student = await studentOfVenue(studentId, gate.access.venueId);
  if (!student) return { ok: false as const, error: "Aluno não encontrado" };

  const openInstallments = await prisma.classPlanInstallment.findMany({
    where: { studentId: student.id, status: "expected" },
    orderBy: { sequence: "asc" },
    select: { id: true, sequence: true, dueOn: true, amountCents: true },
  });

  let feeCents = 0;
  let feeReason = "";
  let feeMethod = student.paymentMethod && !isCourtesy(student.paymentMethod) ? student.paymentMethod : "pix";
  if (openInstallments.length > 0) {
    if (!formData || formData.get("confirmCancelInstallments") !== "true") {
      return {
        ok: false as const,
        needsInstallmentSettlement: true as const,
        openInstallments,
        error: `Ainda há ${openInstallments.length} ${openInstallments.length === 1 ? "parcela" : "parcelas"} a receber. Confirme o cancelamento${openInstallments.length === 1 ? " dela" : " delas"} para encerrar.`,
      };
    }
    const feeRaw = formData.get("cancelFee");
    if (feeRaw !== null && typeof feeRaw === "string" && feeRaw.trim() !== "") {
      const parsedFee = parseBRLToCents(feeRaw);
      if (typeof parsedFee !== "number" || parsedFee < 0 || parsedFee > STUDENT_PRICE_MAX_CENTS) {
        return { ok: false as const, error: "Valor da multa inválido — use, por exemplo, 80 ou 80,00" };
      }
      feeCents = parsedFee;
    }
    feeReason = typeof formData.get("cancelFeeReason") === "string" ? String(formData.get("cancelFeeReason")).trim() : "";
    if (feeCents > 0 && feeReason.length < 3) {
      return { ok: false as const, error: "Informe o motivo da multa (ex.: cancelamento antecipado)" };
    }
    if (feeReason.length > CANCEL_FEE_REASON_MAX) {
      return { ok: false as const, error: `Motivo da multa: até ${CANCEL_FEE_REASON_MAX} caracteres` };
    }
    const methodRaw = formData.get("cancelFeeMethod");
    if (typeof methodRaw === "string" && methodRaw) {
      if (!isStudentPaymentMethod(methodRaw)) {
        return { ok: false as const, error: "Escolha a forma de pagamento da multa" };
      }
      feeMethod = methodRaw;
    }
  }

  const payments = await prisma.classPayment.count({ where: { studentId: student.id } });
  const today = nowInArenaTimeZone().date;
  await prisma.$transaction(async (tx) => {
    if (openInstallments.length > 0) {
      await tx.classPlanInstallment.updateMany({
        where: { studentId: student.id, status: "expected" },
        data: {
          status: "cancelled",
          cancelledAt: new Date(),
          cancelReason: feeReason || "Matrícula encerrada",
        },
      });
    }
    if (feeCents > 0) {
      await tx.classPayment.create({
        data: {
          venueId: gate.access.venueId,
          studentId: student.id,
          paidOn: today,
          amountCents: feeCents,
          method: feeMethod,
          periodStart: today,
          periodEnd: today,
          partial: true,
          kind: "fee",
          discountReason: feeReason || null,
          createdById: gate.access.userId,
        },
      });
    }
    if (payments === 0 && feeCents === 0) {
      // Sem caixa lançado: apaga a matrícula (parcelas canceladas saem no cascade).
      await tx.classStudent.delete({ where: { id: student.id } });
    } else {
      await tx.classStudent.update({
        where: { id: student.id },
        data: { active: false, endedOn: today },
      });
    }
  });
  revalidatePath(`/a/${slug}/admin`);
  return { ok: true as const };
}

/** Desconto do lançamento: vazio = sem desconto. */
function parseDiscount(formData: FormData) {
  const raw = formData.get("discount");
  if (raw === null || (typeof raw === "string" && raw.trim() === "")) return { ok: true as const, cents: 0 };
  const cents = parseBRLToCents(typeof raw === "string" ? raw : "");
  if (typeof cents !== "number" || cents <= 0 || cents > STUDENT_PRICE_MAX_CENTS) {
    return { ok: false as const, error: "Desconto inválido — use, por exemplo, 50 ou 32,50" };
  }
  return { ok: true as const, cents };
}

/**
 * Gerente ou dono registra que o aluno pagou. Pago + desconto, somados aos parciais do mesmo
 * vencimento, que fecham o plano cobrem o período a partir do vencimento atual (dia fixo) e
 * avançam o vencimento; abaixo disso fica como parcial e não avança. Desconto: só o dono.
 */
export async function registerClassPaymentAction(slug: string, formData: FormData) {
  const gate = await assertTurmas(slug, "manager");
  if (!gate.ok) return gate;

  const parsed = classPaymentSchema.safeParse({
    studentId: formData.get("studentId"),
    paidOn: formData.get("paidOn"),
    paymentMethod: formData.get("paymentMethod"),
    confirmPartial: formData.get("confirmPartial") || undefined,
    discountReason: formData.get("discountReason") ?? undefined,
  });
  if (!parsed.success) {
    return { ok: false as const, error: parsed.error.errors[0]?.message || "Dados inválidos" };
  }
  const amount = parseStudentPrice(formData, "amount");
  if (!amount.ok) return { ok: false as const, error: "Valor pago inválido — use, por exemplo, 150 ou 1.200,50" };
  const discount = parseDiscount(formData);
  if (!discount.ok) return discount;
  const discountReason = parsed.data.discountReason;
  if (discount.cents > 0) {
    if (gate.access.role !== "owner") {
      return { ok: false as const, error: "Só o dono pode dar desconto" };
    }
    if (discountReason.length < 3) {
      return { ok: false as const, error: "Informe o motivo do desconto (ex.: 2 aulas canceladas por chuva)" };
    }
  }

  const today = nowInArenaTimeZone().date;
  if (parsed.data.paidOn > today) {
    return { ok: false as const, error: "A data do pagamento não pode ser no futuro" };
  }

  const student = await studentOfVenue(parsed.data.studentId, gate.access.venueId);
  if (!student || !student.active || !student.class.active) {
    return { ok: false as const, error: "Aluno não encontrado" };
  }
  if (student.class.billing !== "venue") {
    return { ok: false as const, error: "Esta turma é do professor: não tem mensalidade" };
  }
  if (isCourtesy(student.paymentMethod)) {
    return { ok: false as const, error: "Aluno cortesia: não tem mensalidade" };
  }
  if (!student.planMonths || !student.priceCents || !student.nextDueDate) {
    return { ok: false as const, error: "Aluno sem plano: o dono precisa completar a matrícula" };
  }

  const priceCents = student.priceCents;
  const currentDue = student.nextDueDate;
  const installmentIdRaw = formData.get("installmentId");
  const installmentId =
    typeof installmentIdRaw === "string" && installmentIdRaw.length > 0 && installmentIdRaw.length <= 64
      ? installmentIdRaw
      : null;

  const nextExpected = await prisma.classPlanInstallment.findFirst({
    where: {
      studentId: student.id,
      status: "expected",
      ...(installmentId ? { id: installmentId } : {}),
    },
    orderBy: [{ sequence: "asc" }],
  });

  // Plano parcelado: registra a parcela sem mexer na cobertura (nextDueDate).
  if (nextExpected || installmentId) {
    if (!nextExpected) {
      return { ok: false as const, error: "Parcela não encontrada ou já registrada" };
    }
    if (discount.cents > 0 && amount.cents + discount.cents > nextExpected.amountCents) {
      return { ok: false as const, error: "O desconto passa do valor da parcela" };
    }
    if (amount.cents + discount.cents < nextExpected.amountCents) {
      return {
        ok: false as const,
        error: "O valor pago (mais eventual desconto) precisa cobrir o valor da parcela",
      };
    }
    try {
      await prisma.$transaction(async (tx) => {
        const locked = await tx.classPlanInstallment.updateMany({
          where: { id: nextExpected.id, status: "expected" },
          data: { status: "expected" },
        });
        if (locked.count === 0) throw new Error("stale");
        const payment = await tx.classPayment.create({
          data: {
            venueId: gate.access.venueId,
            studentId: student.id,
            paidOn: parsed.data.paidOn,
            amountCents: amount.cents,
            method: parsed.data.paymentMethod,
            periodStart: nextExpected.periodStart,
            periodEnd: nextExpected.periodEnd,
            partial: false,
            kind: "tuition",
            discountCents: discount.cents,
            discountReason: discount.cents > 0 ? discountReason : null,
            createdById: gate.access.userId,
          },
        });
        await tx.classPlanInstallment.update({
          where: { id: nextExpected.id },
          data: { status: "received", paymentId: payment.id },
        });
      });
    } catch (err) {
      if (err instanceof Error && err.message === "stale") {
        return { ok: false as const, error: "Esta parcela já foi registrada. Atualize a página." };
      }
      throw err;
    }
    revalidatePath(`/a/${slug}/admin`);
    return { ok: true as const, nextDueDate: currentDue, partial: false, installment: true as const };
  }

  const period = coveredPeriod(currentDue, student.planMonths, student.dueDay ?? dayOfISO(currentDue));

  type Outcome =
    | { kind: "stale" }
    | { kind: "error"; error: string }
    | { kind: "confirm"; missingCents: number }
    | { kind: "saved"; partial: boolean };
  const outcome = await prisma.$transaction(async (tx): Promise<Outcome> => {
    // Trava a matrícula até o fim: dois lançamentos juntos (ou gerente e dono) esperam um ao outro,
    // e o segundo vê o parcial do primeiro. Se o vencimento já mudou, o lançamento está desatualizado.
    const locked = await tx.classStudent.updateMany({
      where: { id: student.id, active: true, nextDueDate: currentDue },
      data: { nextDueDate: currentDue },
    });
    if (locked.count === 0) return { kind: "stale" };

    const previous = await tx.classPayment.aggregate({
      where: { studentId: student.id, partial: true, voidedAt: null, periodStart: currentDue, kind: "tuition" },
      _sum: { amountCents: true, discountCents: true },
    });
    const previousCents = (previous._sum.amountCents ?? 0) + (previous._sum.discountCents ?? 0);
    const settle = settleClassPayment({
      priceCents,
      previousCents,
      amountCents: amount.cents,
      discountCents: discount.cents,
    });
    if (settle.discountError) return { kind: "error", error: settle.discountError };
    if (!settle.complete && parsed.data.confirmPartial !== "true") {
      return { kind: "confirm", missingCents: settle.missingCents };
    }

    if (settle.complete) {
      await tx.classStudent.update({ where: { id: student.id }, data: { nextDueDate: period.periodEnd } });
    }
    await tx.classPayment.create({
      data: {
        venueId: gate.access.venueId,
        studentId: student.id,
        paidOn: parsed.data.paidOn,
        amountCents: amount.cents,
        method: parsed.data.paymentMethod,
        periodStart: period.periodStart,
        periodEnd: settle.complete ? period.periodEnd : period.periodStart,
        partial: !settle.complete,
        kind: "tuition",
        discountCents: discount.cents,
        discountReason: discount.cents > 0 ? discountReason : null,
        createdById: gate.access.userId,
      },
    });
    return { kind: "saved", partial: !settle.complete };
  });

  if (outcome.kind === "stale") {
    return { ok: false as const, error: "Este pagamento já foi registrado. Atualize a página." };
  }
  if (outcome.kind === "error") return { ok: false as const, error: outcome.error };
  if (outcome.kind === "confirm") {
    return {
      ok: false as const,
      needsConfirm: true as const,
      error: `Ainda faltam ${formatBRL(outcome.missingCents)} para fechar o plano (${formatBRL(priceCents)}). Se confirmar, fica como pagamento parcial e o vencimento só avança quando o restante for pago.`,
    };
  }

  revalidatePath(`/a/${slug}/admin`);
  const partial = outcome.partial;
  return { ok: true as const, nextDueDate: partial ? currentDue : period.periodEnd, partial };
}

/** Só o dono desfaz o último lançamento do aluno (fica no histórico como desfeito). */
export async function voidClassPaymentAction(slug: string, paymentId: string) {
  const gate = await assertTurmas(slug);
  if (!gate.ok) return gate;

  if (typeof paymentId !== "string" || !paymentId || paymentId.length > 64) {
    return { ok: false as const, error: "Pagamento não encontrado" };
  }
  const payment = await prisma.classPayment.findUnique({ where: { id: paymentId } });
  if (!payment || payment.venueId !== gate.access.venueId || payment.voidedAt) {
    return { ok: false as const, error: "Pagamento não encontrado" };
  }
  const latest = await prisma.classPayment.findFirst({
    where: { studentId: payment.studentId, voidedAt: null },
    orderBy: { createdAt: "desc" },
    select: { id: true },
  });
  if (latest?.id !== payment.id) {
    return { ok: false as const, error: "Só dá para desfazer o último pagamento do aluno" };
  }

  const dueRestored = await prisma.$transaction(async (tx) => {
    await tx.classPayment.update({ where: { id: payment.id }, data: { voidedAt: new Date() } });
    const linked = await tx.classPlanInstallment.findFirst({
      where: { paymentId: payment.id },
      select: { id: true },
    });
    if (linked) {
      await tx.classPlanInstallment.update({
        where: { id: linked.id },
        data: { status: "expected", paymentId: null },
      });
      // Parcela: a cobertura do ciclo não volta atrás.
      return "installment" as const;
    }
    if (payment.partial || payment.kind === "fee") return "noop" as const;
    // Se o vencimento foi ajustado à mão depois, não mexe nele.
    const back = await tx.classStudent.updateMany({
      where: { id: payment.studentId, nextDueDate: payment.periodEnd },
      data: { nextDueDate: payment.periodStart },
    });
    return back.count > 0 ? ("restored" as const) : ("kept" as const);
  });

  revalidatePath(`/a/${slug}/admin`);
  return {
    ok: true as const,
    notice:
      dueRestored === "kept"
        ? "Pagamento desfeito. O vencimento foi ajustado à mão e não mudou."
        : dueRestored === "installment"
          ? "Pagamento desfeito. A parcela voltou para a receber."
          : undefined,
  };
}

export async function updateClassGraceDaysAction(slug: string, formData: FormData) {
  const gate = await assertTurmas(slug);
  if (!gate.ok) return gate;

  const parsed = classGraceDaysSchema.safeParse(formData.get("classGraceDays"));
  if (!parsed.success) {
    return { ok: false as const, error: parsed.error.errors[0]?.message || "Tolerância inválida" };
  }
  await prisma.venue.update({ where: { id: gate.access.venueId }, data: { classGraceDays: parsed.data } });
  revalidatePath(`/a/${slug}/admin`);
  return { ok: true as const };
}

function parseCoach(formData: FormData) {
  const parsed = coachSchema.safeParse({
    name: formData.get("name") ?? "",
    phone: formData.get("phone") || undefined,
  });
  if (!parsed.success) {
    return { ok: false as const, error: parsed.error.errors[0]?.message || "Dados do professor inválidos" };
  }
  return { ok: true as const, data: { name: parsed.data.name, phone: parsed.data.phone.trim() || null } };
}

/** Dono cadastra um professor para escolher nas turmas. */
export async function createCoachAction(slug: string, formData: FormData) {
  const gate = await assertTurmas(slug);
  if (!gate.ok) return gate;
  const coach = parseCoach(formData);
  if (!coach.ok) return coach;

  const existing = await findCoachByName(gate.access.venueId, coach.data.name);
  if (existing?.active) return { ok: false as const, error: "Já existe um professor com esse nome" };
  if (existing) {
    await prisma.coach.update({ where: { id: existing.id }, data: { active: true, phone: coach.data.phone } });
  } else {
    await prisma.coach.create({ data: { venueId: gate.access.venueId, ...coach.data } });
  }
  revalidatePath(`/a/${slug}/admin`);
  return { ok: true as const };
}

/** Dono corrige nome ou WhatsApp; as turmas e as aulas futuras passam a mostrar o novo. */
export async function updateCoachAction(slug: string, formData: FormData) {
  const gate = await assertTurmas(slug);
  if (!gate.ok) return gate;
  const coachId = formData.get("coachId");
  if (typeof coachId !== "string" || !coachId || coachId.length > 64) {
    return { ok: false as const, error: "Professor não encontrado" };
  }
  const coach = await prisma.coach.findFirst({ where: { id: coachId, venueId: gate.access.venueId, active: true } });
  if (!coach) return { ok: false as const, error: "Professor não encontrado" };
  const parsed = parseCoach(formData);
  if (!parsed.ok) return parsed;

  const sameName = await findCoachByName(gate.access.venueId, parsed.data.name);
  if (sameName && sameName.id !== coach.id) return { ok: false as const, error: "Já existe um professor com esse nome" };

  const today = todayISO();
  await prisma.$transaction(async (tx) => {
    await tx.coach.update({ where: { id: coach.id }, data: parsed.data });
    await tx.classGroup.updateMany({
      where: { coachId: coach.id },
      data: { coachName: parsed.data.name, coachPhone: parsed.data.phone },
    });
    if (parsed.data.phone !== coach.phone) {
      await tx.booking.updateMany({
        where: { classGroup: { coachId: coach.id, active: true }, date: { gte: today }, status: "confirmed" },
        data: { customerPhone: parsed.data.phone ?? "" },
      });
    }
  });
  revalidatePath(`/a/${slug}/admin`);
  return { ok: true as const };
}

/** Sem turma ativa: some da lista (apaga se nunca teve turma; com histórico, só desativa). */
export async function removeCoachAction(slug: string, coachId: string) {
  const gate = await assertTurmas(slug);
  if (!gate.ok) return gate;
  if (typeof coachId !== "string" || !coachId || coachId.length > 64) {
    return { ok: false as const, error: "Professor não encontrado" };
  }
  const coach = await prisma.coach.findFirst({
    where: { id: coachId, venueId: gate.access.venueId },
    select: { id: true, classes: { select: { active: true } } },
  });
  if (!coach) return { ok: false as const, error: "Professor não encontrado" };
  const activeClasses = coach.classes.filter((c) => c.active).length;
  if (activeClasses > 0) {
    return {
      ok: false as const,
      error: `Professor com ${activeClasses} ${activeClasses === 1 ? "turma ativa" : "turmas ativas"}: troque o professor delas antes`,
    };
  }
  if (coach.classes.length === 0) await prisma.coach.delete({ where: { id: coach.id } });
  else await prisma.coach.update({ where: { id: coach.id }, data: { active: false } });
  revalidatePath(`/a/${slug}/admin`);
  return { ok: true as const };
}
