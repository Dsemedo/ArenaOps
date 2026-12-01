"use server";

import { revalidatePath } from "next/cache";
import { prisma } from "./db";
import { requireVenueAccess, type VenueRole } from "./auth";
import { isVenueModuleEnabled } from "./venue-modules";
import { canonicalPhone, phoneKey } from "./phone";
import { isISODate, nowInArenaTimeZone, timeToMinute, weekdayOf } from "./time";
import { linkCustomer } from "./customer-link";
import { normalizeSandSport } from "./ball-rental";
import {
  dayUseKindReceives,
  dayUseHoursError,
  dayUseRunsOn,
  dayUseSaveConflicts,
  isDayUseKind,
  isSingleDateSession,
  parseDayUsePrice,
  syncDayUseSession,
  type DayUseKind,
} from "./day-use";

const CHECK_IN_METHODS = ["pix", "cash", "card", "transfer"] as const;

async function gate(slug: string, minimum: VenueRole) {
  const access = await requireVenueAccess(slug, minimum);
  if (!(await isVenueModuleEnabled(access.venueId, "dayuse"))) {
    return { ok: false as const, error: "Módulo Day use não está liberado para esta arena" };
  }
  return { ok: true as const, access };
}

function parseWeekdays(formData: FormData): number[] | null {
  const days = formData
    .getAll("weekday")
    .map((v) => Number(v))
    .filter((n) => Number.isInteger(n) && n >= 0 && n <= 6);
  const unique = [...new Set(days)];
  return unique.length > 0 ? unique : null;
}

function parseMinutes(formData: FormData): { startMinute: number; endMinute: number } | null {
  const startMinute = timeToMinute(String(formData.get("startTime") || ""));
  const endMinute = timeToMinute(String(formData.get("endTime") || ""));
  if (!Number.isInteger(startMinute) || !Number.isInteger(endMinute)) return null;
  if (startMinute < 0 || endMinute > 24 * 60 || endMinute <= startMinute) return null;
  return { startMinute, endMinute };
}

export async function saveDayUseSessionAction(slug: string, formData: FormData) {
  const opened = await gate(slug, "owner");
  if (!opened.ok) return opened;
  const { access } = opened;

  const today = nowInArenaTimeZone().date;
  const modeRaw = formData.get("mode");
  const singleDateRaw = formData.get("singleDate");
  const isSingleMode =
    modeRaw === "single" ||
    (modeRaw !== "recurring" && typeof singleDateRaw === "string" && singleDateRaw.trim() !== "");

  let singleDate: string | null = null;
  let weekdays: number[] | null = null;

  if (isSingleMode) {
    const candidate = typeof singleDateRaw === "string" ? singleDateRaw.trim() : "";
    if (!isISODate(candidate)) {
      return { ok: false as const, error: "Escolha uma data válida para o day use" };
    }
    if (candidate < today) {
      return { ok: false as const, error: "Escolha uma data de hoje em diante" };
    }
    singleDate = candidate;
    weekdays = [weekdayOf(candidate)];
  } else {
    weekdays = parseWeekdays(formData);
    if (!weekdays) return { ok: false as const, error: "Escolha pelo menos um dia da semana" };
  }

  const minutes = parseMinutes(formData);
  if (!minutes) return { ok: false as const, error: "Horário inválido — o fim precisa ser depois do início" };

  const visitor = parseDayUsePrice(formData.get("visitorPrice"), "Valor do visitante");
  if (!visitor.ok) return visitor;
  const student = parseDayUsePrice(formData.get("studentPrice"), "Valor do aluno");
  if (!student.ok) return student;

  const sportRaw = formData.get("sandSport");
  const sandSport =
    typeof sportRaw === "string" && sportRaw !== "" ? normalizeSandSport(sportRaw) : null;
  if (typeof sportRaw === "string" && sportRaw !== "" && !sandSport) {
    return { ok: false as const, error: "Esporte inválido" };
  }

  const fieldIds = [...new Set(formData.getAll("fieldId").filter((v): v is string => typeof v === "string" && v.length > 0 && v.length <= 64))];
  if (fieldIds.length === 0) return { ok: false as const, error: "Escolha pelo menos uma quadra de areia" };

  const fields = await prisma.field.findMany({
    where: { id: { in: fieldIds }, venueId: access.venueId, active: true, category: "areia" },
    select: { id: true, name: true },
  });
  if (fields.length !== fieldIds.length) {
    return { ok: false as const, error: "Escolha quadras de areia ativas desta arena" };
  }

  const venue = await prisma.venue.findUnique({
    where: { id: access.venueId },
    select: { weekHours: true, openHour: true, closeHour: true },
  });
  if (!venue) return { ok: false as const, error: "Arena não encontrada" };
  const hoursError = dayUseHoursError(venue, weekdays, minutes.startMinute, minutes.endMinute);
  if (hoursError) return { ok: false as const, error: hoursError };

  const sessionIdRaw = formData.get("sessionId");
  const sessionId = typeof sessionIdRaw === "string" && sessionIdRaw.length > 0 ? sessionIdRaw : null;
  let current: { id: string; startDate: string; endDate: string | null } | null = null;
  if (sessionId) {
    current = await prisma.dayUseSession.findFirst({
      where: { id: sessionId, venueId: access.venueId, active: true },
      select: { id: true, startDate: true, endDate: true },
    });
    if (!current) return { ok: false as const, error: "Período não encontrado" };
  }

  const conflict = await dayUseSaveConflicts({
    venueId: access.venueId,
    fieldIds,
    fieldNames: new Map(fields.map((f) => [f.id, f.name])),
    weekdays,
    startMinute: minutes.startMinute,
    endMinute: minutes.endMinute,
    today,
    singleDate,
    excludeSessionId: sessionId ?? undefined,
  });
  if (conflict) return { ok: false as const, error: conflict };

  const startDate =
    singleDate ?? (current && current.endDate === null && current.startDate <= today ? current.startDate : today);
  const endDate = singleDate;

  const data = {
    weekdays,
    startMinute: minutes.startMinute,
    endMinute: minutes.endMinute,
    sandSport,
    visitorPriceCents: visitor.cents,
    studentPriceCents: student.cents,
    startDate,
    endDate,
  };

  let id = sessionId;
  if (id) {
    await prisma.$transaction([
      prisma.dayUseSession.update({ where: { id }, data }),
      prisma.dayUseSessionField.deleteMany({ where: { sessionId: id } }),
      prisma.dayUseSessionField.createMany({ data: fieldIds.map((fieldId) => ({ sessionId: id!, fieldId })) }),
    ]);
  } else {
    const created = await prisma.dayUseSession.create({
      data: {
        ...data,
        venueId: access.venueId,
        fields: { create: fieldIds.map((fieldId) => ({ fieldId })) },
      },
      select: { id: true },
    });
    id = created.id;
  }

  await syncDayUseSession(id, today);
  revalidatePath(`/a/${slug}/admin`);
  revalidatePath(`/a/${slug}/reservar`);
  return { ok: true as const };
}

export async function endDayUseSessionAction(slug: string, sessionId: string) {
  const opened = await gate(slug, "owner");
  if (!opened.ok) return opened;
  if (typeof sessionId !== "string" || sessionId.length === 0 || sessionId.length > 64) {
    return { ok: false as const, error: "Período não encontrado" };
  }
  const session = await prisma.dayUseSession.findFirst({
    where: { id: sessionId, venueId: opened.access.venueId, active: true },
    select: { id: true, startDate: true, endDate: true },
  });
  if (!session) return { ok: false as const, error: "Período não encontrado" };

  const today = nowInArenaTimeZone().date;
  const single = isSingleDateSession(session);
  await prisma.dayUseSession.update({
    where: { id: session.id },
    data: { active: false, endDate: single ? null : today },
  });
  await syncDayUseSession(session.id, today);
  revalidatePath(`/a/${slug}/admin`);
  revalidatePath(`/a/${slug}/reservar`);
  return { ok: true as const };
}

export async function addDayUseCheckInAction(slug: string, formData: FormData) {
  const opened = await gate(slug, "manager");
  if (!opened.ok) return opened;

  const sessionId = formData.get("sessionId");
  const date = formData.get("date");
  const nameRaw = formData.get("name");
  const name = typeof nameRaw === "string" ? nameRaw.trim().replace(/\s+/g, " ") : "";
  const kindRaw = formData.get("kind");
  if (typeof sessionId !== "string" || typeof date !== "string" || !isISODate(date) || !isDayUseKind(kindRaw)) {
    return { ok: false as const, error: "Dados inválidos" };
  }
  if (name.length < 2 || name.length > 80) return { ok: false as const, error: "Informe o nome de quem entrou" };

  const session = await prisma.dayUseSession.findFirst({
    where: { id: sessionId, venueId: opened.access.venueId },
    select: { id: true, active: true, startDate: true, endDate: true, weekdays: true },
  });
  if (!session) return { ok: false as const, error: "Período não encontrado" };
  if (!dayUseRunsOn(session, date)) {
    return { ok: false as const, error: "Não há day use nesse dia" };
  }

  const kind = kindRaw as DayUseKind;
  let amountCents = 0;
  let paymentMethod: string | null = null;
  if (dayUseKindReceives(kind)) {
    const price = parseDayUsePrice(formData.get("amount"), "Valor");
    if (!price.ok) return price;
    amountCents = price.cents;
    if (amountCents > 0) {
      const method = formData.get("paymentMethod");
      if (
        typeof method !== "string" ||
        (method !== "unpaid" && !(CHECK_IN_METHODS as readonly string[]).includes(method))
      ) {
        return { ok: false as const, error: "Escolha como o valor foi pago" };
      }
      paymentMethod = method;
    }
  }

  const phoneRaw = formData.get("phone");
  const phoneText = typeof phoneRaw === "string" ? phoneRaw : "";
  let phone: string | null = null;
  if (phoneText.trim()) {
    phone = canonicalPhone(phoneText);
    if (!phoneKey(phone)) return { ok: false as const, error: "Telefone inválido — use DDD + número" };
  }

  await prisma.dayUseCheckIn.create({
    data: {
      venueId: opened.access.venueId,
      sessionId: session.id,
      date,
      name,
      phone,
      kind,
      amountCents,
      paymentMethod,
      createdById: opened.access.userId,
    },
  });
  if (phone) {
    await linkCustomer(prisma, opened.access.venueId, phone, name, { detectGeneric: true });
  }

  revalidatePath(`/a/${slug}/admin`);
  return { ok: true as const };
}

export async function markDayUseCheckInPaidAction(slug: string, checkInId: string, method: string) {
  const opened = await gate(slug, "manager");
  if (!opened.ok) return opened;
  if (typeof checkInId !== "string" || checkInId.length === 0 || checkInId.length > 64) {
    return { ok: false as const, error: "Lançamento não encontrado" };
  }
  if (typeof method !== "string" || !(CHECK_IN_METHODS as readonly string[]).includes(method)) {
    return { ok: false as const, error: "Escolha como o valor foi pago" };
  }
  const row = await prisma.dayUseCheckIn.findFirst({
    where: { id: checkInId, venueId: opened.access.venueId, voidedAt: null, amountCents: { gt: 0 } },
    select: { id: true },
  });
  if (!row) return { ok: false as const, error: "Lançamento não encontrado" };
  await prisma.dayUseCheckIn.update({ where: { id: row.id }, data: { paymentMethod: method } });
  revalidatePath(`/a/${slug}/admin`);
  return { ok: true as const };
}

export async function voidDayUseCheckInAction(slug: string, checkInId: string) {
  const opened = await gate(slug, "manager");
  if (!opened.ok) return opened;
  if (typeof checkInId !== "string" || checkInId.length === 0 || checkInId.length > 64) {
    return { ok: false as const, error: "Lançamento não encontrado" };
  }
  const row = await prisma.dayUseCheckIn.findFirst({
    where: { id: checkInId, venueId: opened.access.venueId, voidedAt: null },
    select: { id: true },
  });
  if (!row) return { ok: false as const, error: "Lançamento não encontrado" };
  await prisma.dayUseCheckIn.update({ where: { id: row.id }, data: { voidedAt: new Date() } });
  revalidatePath(`/a/${slug}/admin`);
  return { ok: true as const };
}
