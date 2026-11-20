"use server";

import { revalidatePath } from "next/cache";
import bcrypt from "bcryptjs";
import { prisma } from "./db";
import {
  bookingSchema,
  changePasswordSchema,
  createWeeklySeriesSchema,
  fieldSchema,
  updateBookingSchema,
  updateWeeklySeriesSchema,
  venueHoursSchema,
  venueInfoSchema,
  venuePixSchema,
  venuePublicChargeSchema,
  venuePublicRulesSchema,
} from "./validators";
import { encryptSecret, secretHint } from "./secret-crypto";
import { validateMpAccessToken } from "./mercadopago";
import {
  createBookingAtomic,
  createWeeklySeriesWithFirstBookingAtomic,
  updateBookingAtomic,
} from "./bookings";
import { linkCustomer } from "./customer-link";
import { isFeatureEnabled } from "./features";
import { parseBRLToCents } from "./money";
import {
  PIX_CITY_MAX,
  PIX_RECEIVER_NAME_MAX,
  isPixKeyType,
  normalizePixKey,
  sanitizePixText,
} from "./pix";
import { ensureWeeklyBookingsForDate } from "./weekly";
import { dayUseOverlapError, ensureDayUseBookingsForDate } from "./day-use";
import { LOGO_MAX_UPLOAD_BYTES, venueLogoUrl } from "./venue-logo";
import { processVenueLogo, suggestColorFromLogo } from "./venue-logo-server";
import { normalizeBrandColor } from "./brand-color";
import { DEFAULT_FIELD_CATEGORY, fieldCategoryOf, normalizeFieldCategory } from "./field-category";
import { BALL_RENTAL_MAX_CENTS, SAND_SPORTS, SAND_SPORT_LABEL, resolveCourtExtras } from "./ball-rental";
import { Prisma } from "@prisma/client";
import {
  isEmptyTable,
  parseSandPrices,
  priceTableFromForm,
  type PriceTable,
  type SandPrices,
} from "./pricing";
import { FIELD_DESCRIPTION_MAX, FIELD_PHOTO_MAX_UPLOAD_BYTES, fieldPhotoUrl } from "./field-photo";
import { processFieldPhoto } from "./field-photo-server";
import {
  PERFORMANCE_MAX_OFFSET,
  PERFORMANCE_MIN_OFFSET,
  getVenuePerformance,
  parsePerformanceScope,
} from "./performance";
import { hasEnded, isISODate, nowInArenaTimeZone } from "./time";
import {
  fitsHours,
  hoursOnDate,
  outsideHoursMessage,
  venueWeekHours,
  weekEnvelope,
  type WeekHours,
} from "./venue-hours";
import {
  USER_COOKIE,
  createUserSessionToken,
  getCurrentUser,
  requireVenueAccess,
  revokeUserSessions,
  sessionCookieOptions,
  type VenueRole,
} from "./auth";
import { cookies } from "next/headers";

async function assertVenue(slug: string, minimum: VenueRole = "manager") {
  return requireVenueAccess(slug, minimum);
}

/** Mensagens que podem ir para a tela; o resto fica só no log do servidor. */
const USER_FACING_BOOKING_ERRORS = new Set([
  "Reserva não encontrada",
  "Horário inválido: fim deve ser depois do início",
]);

function bookingFailure(err: unknown, fallback: string) {
  const msg = err instanceof Error ? err.message : "";
  if (msg === "CONFLICT") {
    return { ok: false as const, error: "Horário já ocupado neste campo" };
  }
  if (msg === "CLOSED") {
    return { ok: false as const, error: "A agenda está fechada nesse horário" };
  }
  if (msg === "EVENT") {
    return { ok: false as const, error: "Esta marcação é de um evento. Altere pela aba Eventos." };
  }
  if (USER_FACING_BOOKING_ERRORS.has(msg)) {
    return { ok: false as const, error: msg };
  }
  console.error(`${fallback}:`, err);
  return { ok: false as const, error: fallback };
}

/** Campo "price" dos formulários; vazio = a combinar. */
function parsePriceField(formData: FormData) {
  const raw = formData.get("price");
  const cents = parseBRLToCents(typeof raw === "string" ? raw : "");
  if (cents === undefined) {
    return { ok: false as const, error: "Valor inválido — use, por exemplo, 100 ou 120,50" };
  }
  return { ok: true as const, cents };
}

/** Modalidade da areia e bola. O preço da bola é o cadastrado na arena. */
function courtExtras(
  venue: {
    ballFutebolCents: number | null;
    ballVoleiCents: number | null;
    ballFutevoleiCents: number | null;
  },
  category: string,
  formData: FormData,
) {
  return resolveCourtExtras(
    venue,
    fieldCategoryOf(category),
    formData.get("sandSport"),
    formData.get("ballRental") === "on",
  );
}

export async function createBookingAction(slug: string, formData: FormData) {
  const access = await assertVenue(slug, "manager");

  const parsed = bookingSchema.safeParse({
    fieldId: formData.get("fieldId"),
    date: formData.get("date"),
    startMinute: formData.get("startMinute"),
    endMinute: formData.get("endMinute"),
    customerName: formData.get("customerName") || undefined,
    responsibleName: formData.get("responsibleName"),
    customerPhone: formData.get("customerPhone"),
    notes: formData.get("notes") || undefined,
    paymentMethod: formData.get("paymentMethod") || "unpaid",
    mensalista: formData.get("mensalista") === "on" || formData.get("mensalista") === "true",
  });

  if (!parsed.success) {
    return { ok: false as const, error: parsed.error.errors[0]?.message || "Dados inválidos" };
  }

  const data = parsed.data;
  // Gerente marca avulso; mensalista é só do dono.
  if (data.mensalista && access.role !== "owner") {
    return { ok: false as const, error: "Só o dono pode criar mensalista" };
  }
  if (data.endMinute <= data.startMinute) {
    return { ok: false as const, error: "Fim deve ser depois do início" };
  }
  const price = parsePriceField(formData);
  if (!price.ok) return { ok: false as const, error: price.error };

  const venue = await prisma.venue.findUnique({
    where: { slug },
    include: { fields: true },
  });
  if (!venue) return { ok: false as const, error: "Arena não encontrada" };

  const field = venue.fields.find((f) => f.id === data.fieldId);
  if (!field) return { ok: false as const, error: "Campo inválido" };

  const extras = courtExtras(venue, field.category, formData);
  if (!extras.ok) return { ok: false as const, error: extras.error };

  const day = hoursOnDate(venueWeekHours(venue), data.date);
  if (!fitsHours(day, data.startMinute, data.endMinute)) {
    return { ok: false as const, error: outsideHoursMessage(day) };
  }

  await ensureWeeklyBookingsForDate(venue.id, data.date);
  const { ensureClassBookingsForDate } = await import("./classes");
  await ensureClassBookingsForDate(venue.id, data.date);
  await ensureDayUseBookingsForDate(venue.id, data.date);
  if (data.mensalista) {
    const { getDay } = await import("date-fns");
    const { parseISO } = await import("date-fns");
    const overlap = await dayUseOverlapError({
      venueId: venue.id,
      fieldId: data.fieldId,
      weekdays: [getDay(parseISO(data.date))],
      startMinute: data.startMinute,
      endMinute: data.endMinute,
      fromDate: data.date,
    });
    if (overlap) return { ok: false as const, error: overlap };
  }

  try {
    if (data.mensalista) {
      const { getDay, parseISO } = await import("date-fns");
      const weekday = getDay(parseISO(data.date));
      await createWeeklySeriesWithFirstBookingAtomic(
        {
          fieldId: data.fieldId,
          weekday,
          startDate: data.date,
          endDate: null,
          startMinute: data.startMinute,
          endMinute: data.endMinute,
          customerName: data.customerName || null,
          responsibleName: data.responsibleName,
          customerPhone: data.customerPhone,
          notes: data.notes || null,
          paymentMethod: data.paymentMethod,
          priceCents: price.cents,
          ballRentalCents: extras.ballRentalCents,
          sandSport: extras.sandSport,
          active: true,
          createdById: access.userId,
        },
        {
          fieldId: data.fieldId,
          date: data.date,
          startMinute: data.startMinute,
          endMinute: data.endMinute,
          customerName: data.customerName,
          responsibleName: data.responsibleName,
          customerPhone: data.customerPhone,
          notes: data.notes,
          paymentMethod: data.paymentMethod,
          priceCents: price.cents,
          ballRentalCents: extras.ballRentalCents,
          sandSport: extras.sandSport,
          createdById: access.userId,
        },
      );
    } else {
      await createBookingAtomic({
        fieldId: data.fieldId,
        date: data.date,
        startMinute: data.startMinute,
        endMinute: data.endMinute,
        customerName: data.customerName,
        responsibleName: data.responsibleName,
        customerPhone: data.customerPhone,
        notes: data.notes,
        paymentMethod: data.paymentMethod,
        priceCents: price.cents,
        ballRentalCents: extras.ballRentalCents,
        sandSport: extras.sandSport,
        recurrence: "none",
        createdById: access.userId,
      });
    }
  } catch (err) {
    return bookingFailure(err, "Erro ao marcar");
  }

  revalidatePath(`/a/${slug}/admin`);
  return { ok: true as const };
}

export async function updateBookingAction(slug: string, formData: FormData) {
  await assertVenue(slug, "owner");

  const parsed = updateBookingSchema.safeParse({
    bookingId: formData.get("bookingId"),
    fieldId: formData.get("fieldId"),
    startMinute: formData.get("startMinute"),
    endMinute: formData.get("endMinute"),
    customerName: formData.get("customerName") || undefined,
    responsibleName: formData.get("responsibleName"),
    customerPhone: formData.get("customerPhone"),
    notes: formData.get("notes") || undefined,
    paymentMethod: formData.get("paymentMethod") || "unpaid",
    scope: formData.get("scope") || "this",
  });

  if (!parsed.success) {
    return { ok: false as const, error: parsed.error.errors[0]?.message || "Dados inválidos" };
  }

  const data = parsed.data;
  if (data.endMinute <= data.startMinute) {
    return { ok: false as const, error: "Fim deve ser depois do início" };
  }
  const price = parsePriceField(formData);
  if (!price.ok) return { ok: false as const, error: price.error };

  const booking = await prisma.booking.findUnique({
    where: { id: data.bookingId },
    include: { field: true },
  });
  if (!booking || booking.status !== "confirmed") {
    return { ok: false as const, error: "Reserva não encontrada" };
  }
  if (booking.recurrence === "dayuse" || booking.dayUseSessionId) {
    return { ok: false as const, error: "Este horário é day use. Quem pagou entra na aba Day use." };
  }

  const venue = await prisma.venue.findUnique({
    where: { id: booking.field.venueId },
    include: { fields: true },
  });
  if (!venue || venue.slug !== slug) {
    return { ok: false as const, error: "Não autorizado" };
  }

  const field = venue.fields.find((f) => f.id === data.fieldId);
  if (!field) return { ok: false as const, error: "Campo inválido" };

  const extras = courtExtras(venue, field.category, formData);
  if (!extras.ok) return { ok: false as const, error: extras.error };

  const day = hoursOnDate(venueWeekHours(venue), booking.date);
  if (!fitsHours(day, data.startMinute, data.endMinute)) {
    return { ok: false as const, error: outsideHoursMessage(day) };
  }

  try {
    await updateBookingAtomic({
      bookingId: data.bookingId,
      fieldId: data.fieldId,
      date: booking.date,
      startMinute: data.startMinute,
      endMinute: data.endMinute,
      customerName: booking.customerName,
      responsibleName: data.responsibleName,
      customerPhone: data.customerPhone,
      notes: data.notes,
      paymentMethod: data.paymentMethod,
      priceCents: price.cents,
      ballRentalCents: extras.ballRentalCents,
      sandSport: extras.sandSport,
    });

    if (data.scope === "future" && booking.seriesId) {
      await prisma.weeklySeries.update({
        where: { id: booking.seriesId },
        data: {
          fieldId: data.fieldId,
          startMinute: data.startMinute,
          endMinute: data.endMinute,
          customerName: booking.customerName,
          responsibleName: data.responsibleName,
          customerPhone: data.customerPhone,
          customerId: await linkCustomer(prisma, venue.id, data.customerPhone, data.responsibleName, {
            detectGeneric: true,
          }),
          notes: data.notes || null,
          paymentMethod: data.paymentMethod,
          priceCents: price.cents,
          ballRentalCents: extras.ballRentalCents,
          sandSport: extras.sandSport,
        },
      });

      const future = await prisma.booking.findMany({
        where: {
          seriesId: booking.seriesId,
          date: { gt: booking.date },
          status: "confirmed",
        },
      });

      for (const fb of future) {
        await updateBookingAtomic({
          bookingId: fb.id,
          fieldId: data.fieldId,
          date: fb.date,
          startMinute: data.startMinute,
          endMinute: data.endMinute,
          customerName: booking.customerName,
          responsibleName: data.responsibleName,
          customerPhone: data.customerPhone,
          notes: data.notes,
          paymentMethod: data.paymentMethod,
          priceCents: price.cents,
          ballRentalCents: extras.ballRentalCents,
          sandSport: extras.sandSport,
        });
      }
    }
  } catch (err) {
    return bookingFailure(err, "Erro ao atualizar");
  }

  revalidatePath(`/a/${slug}/admin`);
  return { ok: true as const };
}

export async function cancelBookingAction(
  slug: string,
  bookingId: string,
  mode: "this" | "future",
  cancelledBy?: unknown,
) {
  await assertVenue(slug, "owner");
  const by = cancelledBy === "customer" || cancelledBy === "arena" ? cancelledBy : null;

  const booking = await prisma.booking.findUnique({
    where: { id: bookingId },
    include: { field: true },
  });
  if (!booking) return { ok: false as const, error: "Reserva não encontrada" };

  const venue = await prisma.venue.findUnique({ where: { id: booking.field.venueId } });
  if (!venue || venue.slug !== slug) {
    return { ok: false as const, error: "Não autorizado" };
  }
  if (booking.eventId) {
    return { ok: false as const, error: "Esta marcação é de um evento. Cancele pela aba Eventos." };
  }
  if (booking.recurrence === "dayuse" || booking.dayUseSessionId) {
    return { ok: false as const, error: "Este horário é day use. Encerre o período na aba Day use." };
  }

  if (mode === "this" || !booking.seriesId) {
    await prisma.booking.update({
      where: { id: bookingId },
      data: { status: "cancelled", cancelledBy: by },
    });
  } else {
    await prisma.weeklySeries.update({
      where: { id: booking.seriesId },
      data: { active: false, endDate: booking.date },
    });
    await prisma.booking.updateMany({
      where: {
        seriesId: booking.seriesId,
        date: { gte: booking.date },
        status: "confirmed",
      },
      data: { status: "cancelled" },
    });
  }

  revalidatePath(`/a/${slug}/admin`);
  return { ok: true as const };
}

/** Dono ou gerente confirma uma reserva feita pelo link; o cliente passa a ver "Confirmada". */
export async function confirmPublicBookingAction(slug: string, bookingId: string) {
  await assertVenue(slug, "manager");

  if (typeof bookingId !== "string" || !bookingId) {
    return { ok: false as const, error: "Reserva não encontrada" };
  }
  const booking = await prisma.booking.findUnique({
    where: { id: bookingId },
    include: { field: { select: { venue: { select: { slug: true } } } } },
  });
  if (!booking || booking.field.venue.slug !== slug) {
    return { ok: false as const, error: "Reserva não encontrada" };
  }
  if (booking.source !== "public" || booking.status !== "confirmed") {
    return { ok: false as const, error: "Esta marcação não precisa de confirmação" };
  }

  await prisma.booking.updateMany({
    where: { id: bookingId, ownerConfirmedAt: null, status: "confirmed" },
    data: { ownerConfirmedAt: new Date() },
  });

  revalidatePath(`/a/${slug}/admin`);
  return { ok: true as const };
}

/** Dono ou gerente marca (ou desmarca) que o cliente não pagou ou não veio — tira o jogo do faturamento realizado. */
export async function setBookingNotRealizedAction(
  slug: string,
  bookingId: unknown,
  notRealized: unknown,
) {
  await assertVenue(slug, "manager");

  if (typeof bookingId !== "string" || !bookingId || typeof notRealized !== "boolean") {
    return { ok: false as const, error: "Pedido inválido" };
  }
  const booking = await prisma.booking.findUnique({
    where: { id: bookingId },
    select: {
      date: true,
      endMinute: true,
      status: true,
      paymentStatus: true,
      recurrence: true,
      dayUseSessionId: true,
      field: { select: { venue: { select: { slug: true } } } },
    },
  });
  if (!booking || booking.field.venue.slug !== slug) {
    return { ok: false as const, error: "Reserva não encontrada" };
  }
  if (booking.status !== "confirmed") {
    return { ok: false as const, error: "Esta marcação foi cancelada" };
  }
  if (booking.recurrence === "dayuse" || booking.dayUseSessionId) {
    return { ok: false as const, error: "Este horário é day use. O pagamento fica na aba Day use." };
  }
  if (notRealized && !hasEnded(booking.date, booking.endMinute)) {
    return { ok: false as const, error: "Só dá para marcar depois do horário do jogo" };
  }
  if (notRealized && booking.paymentStatus === "paid") {
    return { ok: false as const, error: "Esta marcação está paga. O dono precisa desfazer o pagamento antes." };
  }

  await prisma.booking.update({
    where: { id: bookingId },
    data: { notRealizedAt: notRealized ? new Date() : null },
  });

  revalidatePath(`/a/${slug}/admin`);
  return { ok: true as const };
}

const RECEIVED_METHODS = ["pix", "cash", "card", "transfer"] as const;

/** Dono ou gerente confirma que recebeu o pagamento desta marcação (e a forma). */
export async function markBookingPaidAction(slug: string, bookingId: unknown, method: unknown) {
  const access = await assertVenue(slug, "manager");

  if (typeof bookingId !== "string" || !bookingId || bookingId.length > 64) {
    return { ok: false as const, error: "Pedido inválido" };
  }
  if (!RECEIVED_METHODS.includes(method as (typeof RECEIVED_METHODS)[number])) {
    return { ok: false as const, error: "Escolha a forma de pagamento" };
  }
  const booking = await prisma.booking.findUnique({
    where: { id: bookingId },
    select: {
      status: true,
      paymentStatus: true,
      recurrence: true,
      dayUseSessionId: true,
      field: { select: { venueId: true } },
    },
  });
  if (!booking || booking.field.venueId !== access.venueId) {
    return { ok: false as const, error: "Reserva não encontrada" };
  }
  if (booking.status !== "confirmed") {
    return { ok: false as const, error: "Esta marcação foi cancelada" };
  }
  if (booking.recurrence === "dayuse" || booking.dayUseSessionId) {
    return { ok: false as const, error: "Este horário é day use. O pagamento fica na aba Day use." };
  }
  if (booking.paymentStatus === "paid") {
    return { ok: false as const, error: "Esta marcação já está paga" };
  }

  // Condicional: dois cliques (ou gerente e dono juntos) não gravam duas vezes.
  await prisma.booking.updateMany({
    where: { id: bookingId, status: "confirmed", paymentStatus: { not: "paid" } },
    data: {
      paymentStatus: "paid",
      paymentMethod: method as string,
      paidAt: new Date(),
      paidById: access.userId,
      notRealizedAt: null,
    },
  });

  revalidatePath(`/a/${slug}/admin`);
  return { ok: true as const };
}

/** Só o dono desfaz um "Recebi o pagamento" lançado errado. Pagamento do Mercado Pago não se desfaz aqui. */
export async function unmarkBookingPaidAction(slug: string, bookingId: unknown) {
  const access = await assertVenue(slug, "owner");

  if (typeof bookingId !== "string" || !bookingId || bookingId.length > 64) {
    return { ok: false as const, error: "Pedido inválido" };
  }
  const booking = await prisma.booking.findUnique({
    where: { id: bookingId },
    select: { paymentStatus: true, mpPaymentId: true, field: { select: { venueId: true } } },
  });
  if (!booking || booking.field.venueId !== access.venueId) {
    return { ok: false as const, error: "Reserva não encontrada" };
  }
  if (booking.paymentStatus !== "paid") {
    return { ok: false as const, error: "Esta marcação não está paga" };
  }
  if (booking.mpPaymentId) {
    return { ok: false as const, error: "Pago pelo Mercado Pago: estorno é feito no Mercado Pago" };
  }

  await prisma.booking.update({
    where: { id: bookingId },
    data: { paymentStatus: "not_required", paidAt: null, paidById: null },
  });

  revalidatePath(`/a/${slug}/admin`);
  return { ok: true as const };
}

/** Encerra a série do mensalista a partir de hoje (não cria mais marcações). */
export async function endWeeklySeriesAction(slug: string, seriesId: string) {
  await assertVenue(slug, "owner");

  const series = await prisma.weeklySeries.findUnique({
    where: { id: seriesId },
    include: { field: true },
  });
  if (!series) return { ok: false as const, error: "Mensalista não encontrado" };

  const venue = await prisma.venue.findUnique({ where: { id: series.field.venueId } });
  if (!venue || venue.slug !== slug) {
    return { ok: false as const, error: "Não autorizado" };
  }

  const { todayISO } = await import("./time");
  const today = todayISO();

  await prisma.weeklySeries.update({
    where: { id: seriesId },
    data: { active: false, endDate: today },
  });

  await prisma.booking.updateMany({
    where: {
      seriesId,
      date: { gte: today },
      status: "confirmed",
    },
    data: { status: "cancelled" },
  });

  revalidatePath(`/a/${slug}/admin`);
  return { ok: true as const };
}

/** Cria mensalista pela aba Mensalistas (sem depender da Agenda). */
export async function createWeeklySeriesAction(slug: string, formData: FormData) {
  const access = await assertVenue(slug, "owner");
  const { isVenueModuleEnabled } = await import("./venue-modules");
  if (!(await isVenueModuleEnabled(access.venueId, "mensalistas"))) {
    return { ok: false as const, error: "Módulo Mensalistas não está liberado para esta arena" };
  }

  const parsed = createWeeklySeriesSchema.safeParse({
    fieldId: formData.get("fieldId"),
    weekday: formData.get("weekday"),
    startMinute: formData.get("startMinute"),
    endMinute: formData.get("endMinute"),
    responsibleName: formData.get("responsibleName"),
    customerPhone: formData.get("customerPhone"),
    notes: formData.get("notes") || undefined,
    paymentMethod: formData.get("paymentMethod") || "unpaid",
  });

  if (!parsed.success) {
    return { ok: false as const, error: parsed.error.errors[0]?.message || "Dados inválidos" };
  }

  const data = parsed.data;
  if (data.endMinute <= data.startMinute) {
    return { ok: false as const, error: "Fim deve ser depois do início" };
  }
  const price = parsePriceField(formData);
  if (!price.ok) return { ok: false as const, error: price.error };

  const venue = await prisma.venue.findUnique({
    where: { slug },
    include: { fields: true },
  });
  if (!venue) return { ok: false as const, error: "Arena não encontrada" };

  const field = venue.fields.find((f) => f.id === data.fieldId);
  if (!field) return { ok: false as const, error: "Campo inválido" };

  const extras = courtExtras(venue, field.category, formData);
  if (!extras.ok) return { ok: false as const, error: extras.error };

  const day = venueWeekHours(venue)[data.weekday] ?? null;
  if (!fitsHours(day, data.startMinute, data.endMinute)) {
    return { ok: false as const, error: outsideHoursMessage(day, data.weekday) };
  }

  const { todayISO } = await import("./time");
  const today = todayISO();
  const overlap = await dayUseOverlapError({
    venueId: venue.id,
    fieldId: data.fieldId,
    weekdays: [data.weekday],
    startMinute: data.startMinute,
    endMinute: data.endMinute,
    fromDate: today,
  });
  if (overlap) return { ok: false as const, error: overlap };

  await prisma.weeklySeries.create({
    data: {
      fieldId: data.fieldId,
      weekday: data.weekday,
      startDate: today,
      endDate: null,
      startMinute: data.startMinute,
      endMinute: data.endMinute,
      responsibleName: data.responsibleName,
      customerPhone: data.customerPhone,
      customerId: await linkCustomer(prisma, venue.id, data.customerPhone, data.responsibleName, {
        detectGeneric: true,
      }),
      notes: data.notes || null,
      paymentMethod: data.paymentMethod,
      priceCents: price.cents,
      ballRentalCents: extras.ballRentalCents,
      sandSport: extras.sandSport,
      active: true,
      createdById: access.userId,
    },
  });

  // Se hoje for o dia da série e o slot estiver livre, materializa a marcação.
  await ensureWeeklyBookingsForDate(venue.id, today);

  revalidatePath(`/a/${slug}/admin`);
  return { ok: true as const };
}

/** Atualiza a série do mensalista e as marcações futuras confirmadas. */
export async function updateWeeklySeriesAction(slug: string, formData: FormData) {
  await assertVenue(slug, "owner");

  const parsed = updateWeeklySeriesSchema.safeParse({
    seriesId: formData.get("seriesId"),
    fieldId: formData.get("fieldId"),
    weekday: formData.get("weekday"),
    startMinute: formData.get("startMinute"),
    endMinute: formData.get("endMinute"),
    responsibleName: formData.get("responsibleName"),
    customerPhone: formData.get("customerPhone"),
    notes: formData.get("notes") || undefined,
    paymentMethod: formData.get("paymentMethod") || "unpaid",
  });

  if (!parsed.success) {
    return { ok: false as const, error: parsed.error.errors[0]?.message || "Dados inválidos" };
  }

  const data = parsed.data;
  if (data.endMinute <= data.startMinute) {
    return { ok: false as const, error: "Fim deve ser depois do início" };
  }
  const price = parsePriceField(formData);
  if (!price.ok) return { ok: false as const, error: price.error };

  const series = await prisma.weeklySeries.findUnique({
    where: { id: data.seriesId },
    include: { field: true },
  });
  if (!series || !series.active) {
    return { ok: false as const, error: "Mensalista não encontrado" };
  }

  const venue = await prisma.venue.findUnique({
    where: { id: series.field.venueId },
    include: { fields: true },
  });
  if (!venue || venue.slug !== slug) {
    return { ok: false as const, error: "Não autorizado" };
  }

  const field = venue.fields.find((f) => f.id === data.fieldId);
  if (!field) return { ok: false as const, error: "Campo inválido" };

  const extras = courtExtras(venue, field.category, formData);
  if (!extras.ok) return { ok: false as const, error: extras.error };

  const day = venueWeekHours(venue)[data.weekday] ?? null;
  if (!fitsHours(day, data.startMinute, data.endMinute)) {
    return { ok: false as const, error: outsideHoursMessage(day, data.weekday) };
  }

  const { todayISO } = await import("./time");
  const today = todayISO();
  const overlap = await dayUseOverlapError({
    venueId: venue.id,
    fieldId: data.fieldId,
    weekdays: [data.weekday],
    startMinute: data.startMinute,
    endMinute: data.endMinute,
    fromDate: today,
  });
  if (overlap) return { ok: false as const, error: overlap };
  const weekdayChanged = data.weekday !== series.weekday;

  try {
    await prisma.weeklySeries.update({
      where: { id: data.seriesId },
      data: {
        fieldId: data.fieldId,
        weekday: data.weekday,
        startMinute: data.startMinute,
        endMinute: data.endMinute,
        responsibleName: data.responsibleName,
        customerPhone: data.customerPhone,
        customerId: await linkCustomer(prisma, venue.id, data.customerPhone, data.responsibleName, {
          detectGeneric: true,
        }),
        notes: data.notes || null,
        paymentMethod: data.paymentMethod,
        priceCents: price.cents,
        ballRentalCents: extras.ballRentalCents,
        sandSport: extras.sandSport,
      },
    });

    if (weekdayChanged) {
      await prisma.booking.updateMany({
        where: {
          seriesId: data.seriesId,
          date: { gte: today },
          status: "confirmed",
        },
        data: { status: "cancelled" },
      });
    } else {
      const future = await prisma.booking.findMany({
        where: {
          seriesId: data.seriesId,
          date: { gte: today },
          status: "confirmed",
        },
      });

      for (const fb of future) {
        await updateBookingAtomic({
          bookingId: fb.id,
          fieldId: data.fieldId,
          date: fb.date,
          startMinute: data.startMinute,
          endMinute: data.endMinute,
          customerName: series.customerName,
          responsibleName: data.responsibleName,
          customerPhone: data.customerPhone,
          notes: data.notes,
          paymentMethod: data.paymentMethod,
          priceCents: price.cents,
          ballRentalCents: extras.ballRentalCents,
          sandSport: extras.sandSport,
        });
      }
    }
  } catch (err) {
    return bookingFailure(err, "Erro ao atualizar");
  }

  revalidatePath(`/a/${slug}/admin`);
  return { ok: true as const };
}

export async function updateVenueInfoAction(slug: string, formData: FormData) {
  await assertVenue(slug, "owner");

  const parsed = venueInfoSchema.safeParse({
    name: formData.get("name"),
    phone: formData.get("phone") || undefined,
    address: formData.get("address") || undefined,
  });

  if (!parsed.success) {
    return { ok: false as const, error: parsed.error.errors[0]?.message || "Dados inválidos" };
  }

  const data = parsed.data;
  await prisma.venue.update({
    where: { slug },
    data: {
      name: data.name,
      phone: data.phone || null,
      address: data.address || null,
    },
  });

  revalidatePath(`/a/${slug}/admin`);
  revalidatePath(`/a/${slug}/reservar`);
  return { ok: true as const };
}

const WEEKDAY_NAME = ["Domingo", "Segunda", "Terça", "Quarta", "Quinta", "Sexta", "Sábado"];

/** Horário por dia da semana; o horário geral vira a abertura mais cedo e o fechamento mais tarde. */
export async function updateVenueHoursAction(slug: string, formData: FormData) {
  const access = await assertVenue(slug, "owner");

  const week: WeekHours = [];
  for (let wd = 0; wd < 7; wd++) {
    if (formData.get(`open_${wd}`) !== "on") {
      week.push(null);
      continue;
    }
    const parsed = venueHoursSchema.safeParse({
      openHour: formData.get(`openHour_${wd}`),
      closeHour: formData.get(`closeHour_${wd}`),
    });
    if (!parsed.success) {
      return { ok: false as const, error: `${WEEKDAY_NAME[wd]}: ${parsed.error.errors[0]?.message || "horário inválido"}` };
    }
    if (parsed.data.closeHour <= parsed.data.openHour) {
      return { ok: false as const, error: `${WEEKDAY_NAME[wd]}: o fechamento deve ser depois da abertura` };
    }
    week.push({ open: parsed.data.openHour, close: parsed.data.closeHour });
  }
  const envelope = weekEnvelope(week);
  if (!envelope) return { ok: false as const, error: "A arena precisa abrir em pelo menos um dia" };

  await prisma.venue.update({
    where: { id: access.venueId },
    data: { weekHours: week, openHour: envelope.openHour, closeHour: envelope.closeHour },
  });

  // Mudar o horário não cancela nada: só avisa o que ficou fora.
  const upcoming = await prisma.booking.findMany({
    where: { field: { venueId: access.venueId }, status: "confirmed", date: { gte: nowInArenaTimeZone().date } },
    select: { date: true, startMinute: true, endMinute: true },
  });
  const outside = upcoming.filter((b) => !fitsHours(hoursOnDate(week, b.date), b.startMinute, b.endMinute)).length;

  revalidatePath(`/a/${slug}/admin`);
  revalidatePath(`/a/${slug}/reservar`);
  return {
    ok: true as const,
    notice:
      outside > 0
        ? `Salvo. ${outside === 1 ? "1 reserva já marcada fica" : `${outside} reservas já marcadas ficam`} fora do novo horário e ${outside === 1 ? "continua" : "continuam"} na Agenda.`
        : undefined,
  };
}

function publicBookingUnavailable(slug: string) {
  return isFeatureEnabled("publicBooking", slug)
    ? null
    : { ok: false as const, error: "Reserva pelo link indisponível para esta arena" };
}

/** Liga/desliga na hora, pelo interruptor da lista de Ajustes. */
export async function setPublicBookingEnabledAction(slug: string, enabled: unknown) {
  await assertVenue(slug, "owner");
  const unavailable = publicBookingUnavailable(slug);
  if (unavailable) return unavailable;
  if (typeof enabled !== "boolean") return { ok: false as const, error: "Pedido inválido" };

  await prisma.venue.update({ where: { slug }, data: { publicBookingEnabled: enabled } });
  revalidatePath(`/a/${slug}/admin`);
  revalidatePath(`/a/${slug}/reservar`);
  return { ok: true as const };
}

export async function updatePublicRulesAction(slug: string, formData: FormData) {
  await assertVenue(slug, "owner");
  const unavailable = publicBookingUnavailable(slug);
  if (unavailable) return unavailable;

  const parsed = venuePublicRulesSchema.safeParse({
    publicMinNoticeMorningMinutes: formData.get("publicMinNoticeMorningMinutes"),
    publicMinNoticeAfternoonMinutes: formData.get("publicMinNoticeAfternoonMinutes"),
    publicMinNoticeEveningMinutes: formData.get("publicMinNoticeEveningMinutes"),
    publicStartStepMinutes: formData.get("publicStartStepMinutes"),
    publicHalfHourDurations: formData.get("publicHalfHourDurations"),
  });
  if (!parsed.success) {
    return { ok: false as const, error: parsed.error.errors[0]?.message || "Dados inválidos" };
  }

  await prisma.venue.update({
    where: { slug },
    data: parsed.data,
  });
  revalidatePath(`/a/${slug}/admin`);
  revalidatePath(`/a/${slug}/reservar`);
  return { ok: true as const };
}

export async function updateVenuePixAction(slug: string, formData: FormData) {
  await assertVenue(slug, "owner");
  const unavailable = publicBookingUnavailable(slug);
  if (unavailable) return unavailable;

  const pix = parseVenuePix(formData);
  if (!pix.ok) return { ok: false as const, error: pix.error };

  // Salvar Pix estático liga esse modo e desliga Mercado Pago na cobrança do link.
  await prisma.venue.update({
    where: { slug },
    data: {
      ...pix.data,
      publicChargeMode: pix.data.pixKey ? "pix_static" : "none",
    },
  });
  revalidatePath(`/a/${slug}/admin`);
  revalidatePath(`/a/${slug}/reservar`);
  return { ok: true as const };
}

/**
 * Modo de cobrança no link: none | pix_static | mercadopago (exclusivos).
 * No Mercado Pago, o Access Token da arena é validado e guardado criptografado.
 */
export async function updateVenuePublicChargeAction(slug: string, formData: FormData) {
  await assertVenue(slug, "owner");
  const unavailable = publicBookingUnavailable(slug);
  if (unavailable) return unavailable;

  const parsed = venuePublicChargeSchema.safeParse({
    publicChargeMode: formData.get("publicChargeMode"),
    mpAccessToken: formData.get("mpAccessToken") || undefined,
    clearMpToken: formData.get("clearMpToken") || undefined,
  });
  if (!parsed.success) {
    return { ok: false as const, error: parsed.error.errors[0]?.message || "Dados inválidos" };
  }

  const { publicChargeMode, mpAccessToken, clearMpToken } = parsed.data;
  const current = await prisma.venue.findUnique({
    where: { slug },
    select: {
      pixKey: true,
      pixKeyType: true,
      mpAccessTokenEnc: true,
    },
  });
  if (!current) return { ok: false as const, error: "Arena não encontrada" };

  if (publicChargeMode === "pix_static") {
    if (!current.pixKey || !isPixKeyType(current.pixKeyType)) {
      // Permite salvar Pix + modo no mesmo submit (campos pix_* no form).
      const pix = parseVenuePix(formData);
      if (!pix.ok) return { ok: false as const, error: pix.error };
      if (!pix.data.pixKey) {
        return { ok: false as const, error: "Cadastre a chave Pix para usar Pix estático." };
      }
      await prisma.venue.update({
        where: { slug },
        data: { ...pix.data, publicChargeMode: "pix_static" },
      });
    } else {
      const pix = parseVenuePix(formData);
      if (!pix.ok) return { ok: false as const, error: pix.error };
      await prisma.venue.update({
        where: { slug },
        data: {
          ...(pix.data.pixKey ? pix.data : {}),
          publicChargeMode: "pix_static",
        },
      });
    }
    revalidatePath(`/a/${slug}/admin`);
    revalidatePath(`/a/${slug}/reservar`);
    return { ok: true as const };
  }

  if (publicChargeMode === "mercadopago") {
    if (clearMpToken && !(mpAccessToken?.trim())) {
      await prisma.venue.update({
        where: { slug },
        data: {
          publicChargeMode: "none",
          mpAccessTokenEnc: null,
          mpTokenHint: null,
        },
      });
      revalidatePath(`/a/${slug}/admin`);
      revalidatePath(`/a/${slug}/reservar`);
      return { ok: true as const };
    }

    let enc = current.mpAccessTokenEnc;
    let hint: string | null | undefined = undefined;
    const token = mpAccessToken?.trim() || "";
    if (token) {
      if (token.length < 20) {
        return { ok: false as const, error: "Access Token do Mercado Pago inválido." };
      }
      const check = await validateMpAccessToken(token);
      if (!check.ok) return { ok: false as const, error: check.error };
      enc = encryptSecret(token);
      hint = secretHint(token);
    }

    if (!enc) {
      return {
        ok: false as const,
        error: "Cole o Access Token de produção (ou teste) da conta Mercado Pago da arena.",
      };
    }

    await prisma.venue.update({
      where: { slug },
      data: {
        publicChargeMode: "mercadopago",
        mpAccessTokenEnc: enc,
        ...(hint !== undefined ? { mpTokenHint: hint } : {}),
      },
    });
    revalidatePath(`/a/${slug}/admin`);
    revalidatePath(`/a/${slug}/reservar`);
    return { ok: true as const };
  }

  // none
  await prisma.venue.update({
    where: { slug },
    data: { publicChargeMode: "none" },
  });
  revalidatePath(`/a/${slug}/admin`);
  revalidatePath(`/a/${slug}/reservar`);
  return { ok: true as const };
}

/** Só remove o token guardado e volta a cobrança do link para “sem cobrança online”. */
export async function clearVenueMpTokenAction(slug: string) {
  await assertVenue(slug, "owner");
  await prisma.venue.update({
    where: { slug },
    data: {
      mpAccessTokenEnc: null,
      mpTokenHint: null,
      publicChargeMode: "none",
    },
  });
  revalidatePath(`/a/${slug}/admin`);
  revalidatePath(`/a/${slug}/reservar`);
  return { ok: true as const };
}

export async function uploadVenueLogoAction(slug: string, formData: FormData) {
  await assertVenue(slug, "owner");

  const file = formData.get("logo");
  if (!(file instanceof File) || file.size === 0) {
    return { ok: false as const, error: "Escolha uma imagem." };
  }
  if (file.size > LOGO_MAX_UPLOAD_BYTES) {
    return { ok: false as const, error: "Imagem muito grande. Use uma de até 900 KB." };
  }

  const processed = await processVenueLogo(Buffer.from(await file.arrayBuffer()));
  if (!processed) {
    return { ok: false as const, error: "Use uma imagem JPG, PNG ou WebP." };
  }

  const venue = await prisma.venue.findUnique({ where: { slug }, select: { id: true } });
  if (!venue) return { ok: false as const, error: "Arena não encontrada" };

  const saved = await prisma.venueLogo.upsert({
    where: { venueId: venue.id },
    create: { venueId: venue.id, ...processed },
    update: processed,
    select: { updatedAt: true },
  });

  revalidatePath(`/a/${slug}/admin`);
  revalidatePath(`/a/${slug}/reservar`);
  return { ok: true as const, logoUrl: venueLogoUrl(slug, saved.updatedAt) };
}

export async function removeVenueLogoAction(slug: string) {
  await assertVenue(slug, "owner");

  await prisma.venueLogo.deleteMany({ where: { venue: { slug } } });

  revalidatePath(`/a/${slug}/admin`);
  revalidatePath(`/a/${slug}/reservar`);
  return { ok: true as const };
}

export async function suggestBrandColorAction(slug: string) {
  await assertVenue(slug, "owner");

  const logo = await prisma.venueLogo.findFirst({ where: { venue: { slug } }, select: { webp: true } });
  if (!logo) return { ok: false as const, error: "Envie o logo da arena primeiro." };

  const color = await suggestColorFromLogo(Buffer.from(logo.webp));
  if (!color) return { ok: false as const, error: "Não deu para tirar uma cor desse logo. Escolha manualmente." };
  return { ok: true as const, color };
}

/** `color` null volta às cores padrão. */
export async function updateBrandColorAction(slug: string, color: unknown) {
  await assertVenue(slug, "owner");
  if (!isFeatureEnabled("publicBooking", slug)) {
    return { ok: false as const, error: "Reserva pelo link indisponível para esta arena" };
  }

  let brandColor: string | null = null;
  if (color !== null) {
    brandColor = normalizeBrandColor(color);
    if (!brandColor) return { ok: false as const, error: "Cor inválida" };
  }

  await prisma.venue.update({ where: { slug }, data: { brandColor } });
  revalidatePath(`/a/${slug}/admin`);
  revalidatePath(`/a/${slug}/reservar`);
  return { ok: true as const };
}

/**
 * Valor por hora de cada campo (`price_<fieldId>`) e da bola por tipo de campo, salvos juntos.
 * Campo ausente no envio mantém o valor atual; vazio = a combinar / não oferece bola.
 */
export async function updatePricesAction(slug: string, formData: FormData) {
  const access = await assertVenue(slug, "owner");

  const venue = await prisma.venue.findUnique({
    where: { slug },
    select: { id: true, sandPrices: true, fields: { select: { id: true, name: true, category: true } } },
  });
  if (!venue) return { ok: false as const, error: "Arena não encontrada" };
  const { isVenueModuleEnabled } = await import("./venue-modules");
  // Tabelas só valem com o módulo "Preços detalhados"; sem ele, o que vier é ignorado.
  const detailed = await isVenueModuleEnabled(access.venueId, "precos");

  // Tabela do campo de futebol (`table_field_<id>`): não mexe no preço por hora, que volta a valer sem o módulo.
  const fieldTables: { id: string; table: PriceTable | null }[] = [];
  for (const field of detailed ? venue.fields.filter((f) => f.category === "futebol") : []) {
    const raw = formData.get(`table_field_${field.id}`);
    if (raw === null) continue;
    const parsed = priceTableFromForm(raw);
    if (!parsed.ok) return { ok: false as const, error: `${field.name}: ${parsed.error}` };
    fieldTables.push({ id: field.id, table: isEmptyTable(parsed.table) ? null : parsed.table });
  }

  // Tabela de cada esporte de areia (`table_sport_<esporte>`); sem nenhum valor = sem tabela.
  let sandPrices: SandPrices | undefined;
  for (const sport of detailed ? SAND_SPORTS : []) {
    const raw = formData.get(`table_sport_${sport}`);
    if (raw === null) continue;
    sandPrices ??= parseSandPrices(venue.sandPrices);
    const parsed = priceTableFromForm(raw);
    if (!parsed.ok) return { ok: false as const, error: `${SAND_SPORT_LABEL[sport]}: ${parsed.error}` };
    if (isEmptyTable(parsed.table)) delete sandPrices[sport];
    else sandPrices[sport] = parsed.table;
  }

  const readCents = (name: string, max?: number): { value: number | null | undefined } | null => {
    const raw = formData.get(name);
    if (raw === null) return { value: undefined };
    if (typeof raw !== "string") return null;
    const cents = parseBRLToCents(raw);
    if (cents === undefined || (cents !== null && max !== undefined && cents > max)) return null;
    return { value: cents };
  };

  const fieldPrices: { id: string; cents: number | null }[] = [];
  for (const field of venue.fields) {
    const price = readCents(`price_${field.id}`);
    if (!price) {
      return {
        ok: false as const,
        error: `${field.name}: valor inválido — use, por exemplo, 100 ou 120,50`,
      };
    }
    if (price.value !== undefined) fieldPrices.push({ id: field.id, cents: price.value });
  }

  const ballFutebol = readCents("ballFutebol", BALL_RENTAL_MAX_CENTS);
  const ballVolei = readCents("ballVolei", BALL_RENTAL_MAX_CENTS);
  const ballFutevolei = readCents("ballFutevolei", BALL_RENTAL_MAX_CENTS);
  if (!ballFutebol || !ballVolei || !ballFutevolei) {
    return { ok: false as const, error: "Valor da bola inválido — use, por exemplo, 10 ou 12,50 (até R$ 1.000)" };
  }
  const touchesBall =
    ballFutebol.value !== undefined || ballVolei.value !== undefined || ballFutevolei.value !== undefined;
  if (touchesBall && !isFeatureEnabled("publicBooking", slug)) {
    return { ok: false as const, error: "Aluguel de bola indisponível para esta arena" };
  }

  await prisma.$transaction([
    ...fieldPrices.map((p) =>
      prisma.field.update({ where: { id: p.id }, data: { hourlyPriceCents: p.cents } }),
    ),
    ...fieldTables.map((t) =>
      prisma.field.update({
        where: { id: t.id },
        data: { priceTable: t.table ?? Prisma.DbNull },
      }),
    ),
    ...(sandPrices
      ? [
          prisma.venue.update({
            where: { id: venue.id },
            data: { sandPrices: Object.keys(sandPrices).length > 0 ? sandPrices : Prisma.DbNull },
          }),
        ]
      : []),
    ...(touchesBall
      ? [
          prisma.venue.update({
            where: { id: venue.id },
            data: {
              ballFutebolCents: ballFutebol.value,
              ballVoleiCents: ballVolei.value,
              ballFutevoleiCents: ballFutevolei.value,
            },
          }),
        ]
      : []),
  ]);

  revalidatePath(`/a/${slug}/admin`);
  revalidatePath(`/a/${slug}/reservar`);
  return { ok: true as const };
}

/** Painel de desempenho (reservas, faturamento previsto e realizado) — só o dono. */
export async function getVenuePerformanceAction(
  slug: string,
  period: unknown,
  offset: unknown,
  scope?: unknown,
) {
  const access = await assertVenue(slug, "owner");
  const { isVenueModuleEnabled } = await import("./venue-modules");
  if (!(await isVenueModuleEnabled(access.venueId, "desempenho"))) {
    return { ok: false as const, error: "Módulo Desempenho não está liberado para esta arena" };
  }
  if (period !== "week" && period !== "month") {
    return { ok: false as const, error: "Período inválido" };
  }
  if (
    typeof offset !== "number" ||
    !Number.isInteger(offset) ||
    offset < PERFORMANCE_MIN_OFFSET ||
    offset > PERFORMANCE_MAX_OFFSET
  ) {
    return { ok: false as const, error: "Período inválido" };
  }
  const parsedScope = parsePerformanceScope(scope);
  if (!parsedScope) return { ok: false as const, error: "Filtro inválido" };
  return getVenuePerformance(access.venueId, period, offset, nowInArenaTimeZone(), parsedScope);
}

/** Visão "Turmas" do Desempenho: mensalidades por turma, com alunos (só o dono). */
export async function getClassReportAction(slug: string, period: unknown, offset: unknown) {
  const access = await assertVenue(slug, "owner");
  const { isVenueModuleEnabled } = await import("./venue-modules");
  if (
    !(await isVenueModuleEnabled(access.venueId, "desempenho")) ||
    !(await isVenueModuleEnabled(access.venueId, "turmas"))
  ) {
    return { ok: false as const, error: "Módulo não liberado para esta arena" };
  }
  if (period !== "week" && period !== "month") return { ok: false as const, error: "Período inválido" };
  if (
    typeof offset !== "number" ||
    !Number.isInteger(offset) ||
    offset < PERFORMANCE_MIN_OFFSET ||
    offset > PERFORMANCE_MAX_OFFSET
  ) {
    return { ok: false as const, error: "Período inválido" };
  }
  const { getClassReport } = await import("./class-report");
  const data = await getClassReport(access.venueId, period, offset, nowInArenaTimeZone());
  return { ok: true as const, data };
}

/** Chave vazia desliga o Pix; preenchida exige tipo válido, titular e cidade. */
function parseVenuePix(formData: FormData) {
  const parsed = venuePixSchema.safeParse({
    pixKeyType: formData.get("pixKeyType") ?? undefined,
    pixKey: formData.get("pixKey") ?? undefined,
    pixReceiverName: formData.get("pixReceiverName") ?? undefined,
    pixCity: formData.get("pixCity") ?? undefined,
  });
  if (!parsed.success) {
    return { ok: false as const, error: parsed.error.errors[0]?.message || "Dados do Pix inválidos" };
  }
  const { pixKeyType, pixKey, pixReceiverName, pixCity } = parsed.data;

  if (!pixKey) {
    return {
      ok: true as const,
      data: { pixKeyType: null, pixKey: null, pixReceiverName: null, pixCity: null },
    };
  }
  if (!isPixKeyType(pixKeyType)) {
    return { ok: false as const, error: "Escolha o tipo da chave Pix" };
  }
  const key = normalizePixKey(pixKeyType, pixKey);
  if (!key) {
    return { ok: false as const, error: "Chave Pix inválida para o tipo escolhido" };
  }
  if (sanitizePixText(pixReceiverName ?? "", PIX_RECEIVER_NAME_MAX).length < 2) {
    return { ok: false as const, error: "Informe o nome do titular da conta Pix" };
  }
  if (sanitizePixText(pixCity ?? "", PIX_CITY_MAX).length < 2) {
    return { ok: false as const, error: "Informe a cidade do titular da conta Pix" };
  }
  return {
    ok: true as const,
    data: {
      pixKeyType,
      pixKey: key,
      pixReceiverName: pixReceiverName!,
      pixCity: pixCity!,
    },
  };
}

export async function addFieldAction(slug: string, formData: FormData) {
  await assertVenue(slug, "owner");
  const parsed = fieldSchema.safeParse({ name: formData.get("name") });
  if (!parsed.success) {
    return { ok: false as const, error: "Nome do campo obrigatório" };
  }
  const rawCategory = formData.get("category");
  const category =
    rawCategory === null ? DEFAULT_FIELD_CATEGORY : normalizeFieldCategory(rawCategory);
  if (!category) return { ok: false as const, error: "Tipo inválido" };

  const venue = await prisma.venue.findUnique({
    where: { slug },
    include: { fields: true },
  });
  if (!venue) return { ok: false as const, error: "Arena não encontrada" };

  const maxOrder = venue.fields.reduce((m, f) => Math.max(m, f.sortOrder), -1);
  await prisma.field.create({
    data: {
      venueId: venue.id,
      name: parsed.data.name,
      sortOrder: maxOrder + 1,
      active: true,
      category,
    },
  });

  revalidatePath(`/a/${slug}/admin`);
  return { ok: true as const };
}

export async function toggleFieldActiveAction(slug: string, fieldId: string, active: boolean) {
  await assertVenue(slug, "owner");
  const venue = await prisma.venue.findUnique({
    where: { slug },
    include: { fields: true },
  });
  if (!venue) return { ok: false as const, error: "Arena não encontrada" };
  const field = venue.fields.find((f) => f.id === fieldId);
  if (!field) return { ok: false as const, error: "Campo não encontrado" };

  await prisma.field.update({ where: { id: fieldId }, data: { active } });
  revalidatePath(`/a/${slug}/admin`);
  return { ok: true as const };
}

async function findVenueField(slug: string, fieldId: unknown) {
  if (typeof fieldId !== "string" || fieldId.length === 0 || fieldId.length > 40) return null;
  return prisma.field.findFirst({ where: { id: fieldId, venue: { slug } }, select: { id: true } });
}

function normalizeFieldDescription(raw: string): string {
  return raw
    .replace(/\r\n?/g, "\n")
    .replace(/[^\S\n]+/g, " ")
    .replace(/[\u0000-\u0009\u000B-\u001F\u007F]/g, "")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

/** Nome, valor por hora e descrição do campo, salvos juntos. */
export async function updateFieldAction(slug: string, fieldId: string, formData: FormData) {
  await assertVenue(slug, "owner");

  const parsed = fieldSchema.safeParse({ name: formData.get("name") });
  if (!parsed.success) {
    return { ok: false as const, error: "Nome inválido" };
  }

  const rawPrice = formData.get("hourlyPrice");
  const hourlyPriceCents = parseBRLToCents(typeof rawPrice === "string" ? rawPrice : "");
  if (hourlyPriceCents === undefined) {
    return { ok: false as const, error: "Valor inválido — use, por exemplo, 100 ou 120,50" };
  }

  const rawDescription = formData.get("description");
  if (rawDescription !== null && typeof rawDescription !== "string") {
    return { ok: false as const, error: "Pedido inválido" };
  }
  const description = normalizeFieldDescription(rawDescription ?? "");
  if (description.length > FIELD_DESCRIPTION_MAX) {
    return { ok: false as const, error: `Descrição muito longa — até ${FIELD_DESCRIPTION_MAX} caracteres` };
  }

  // Ausente = mantém o tipo atual.
  const rawCategory = formData.get("category");
  const category = rawCategory === null ? undefined : normalizeFieldCategory(rawCategory);
  if (category === null) return { ok: false as const, error: "Tipo inválido" };

  const field = await findVenueField(slug, fieldId);
  if (!field) return { ok: false as const, error: "Campo não encontrado" };

  await prisma.field.update({
    where: { id: field.id },
    data: { name: parsed.data.name, hourlyPriceCents, description: description || null, category },
  });

  revalidatePath(`/a/${slug}/admin`);
  revalidatePath(`/a/${slug}/reservar`);
  return { ok: true as const };
}

export async function uploadFieldPhotoAction(slug: string, fieldId: string, formData: FormData) {
  await assertVenue(slug, "owner");

  const field = await findVenueField(slug, fieldId);
  if (!field) return { ok: false as const, error: "Campo não encontrado" };

  const file = formData.get("photo");
  if (!(file instanceof File) || file.size === 0) {
    return { ok: false as const, error: "Escolha uma foto." };
  }
  if (file.size > FIELD_PHOTO_MAX_UPLOAD_BYTES) {
    return { ok: false as const, error: "Foto muito grande. Use uma de até 900 KB." };
  }

  const webp = await processFieldPhoto(Buffer.from(await file.arrayBuffer()));
  if (!webp) {
    return { ok: false as const, error: "Use uma foto JPG, PNG ou WebP." };
  }

  const saved = await prisma.fieldPhoto.upsert({
    where: { fieldId: field.id },
    create: { fieldId: field.id, webp },
    update: { webp },
    select: { updatedAt: true },
  });

  revalidatePath(`/a/${slug}/admin`);
  revalidatePath(`/a/${slug}/reservar`);
  return { ok: true as const, photoUrl: fieldPhotoUrl(slug, field.id, saved.updatedAt) };
}

export async function removeFieldPhotoAction(slug: string, fieldId: string) {
  await assertVenue(slug, "owner");

  const field = await findVenueField(slug, fieldId);
  if (!field) return { ok: false as const, error: "Campo não encontrado" };

  await prisma.fieldPhoto.deleteMany({ where: { fieldId: field.id } });
  revalidatePath(`/a/${slug}/admin`);
  revalidatePath(`/a/${slug}/reservar`);
  return { ok: true as const };
}

export async function deleteFieldAction(slug: string, fieldId: string) {
  await assertVenue(slug, "owner");

  const venue = await prisma.venue.findUnique({
    where: { slug },
    include: { fields: true },
  });
  if (!venue) return { ok: false as const, error: "Arena não encontrada" };

  const field = venue.fields.find((f) => f.id === fieldId);
  if (!field) return { ok: false as const, error: "Campo não encontrado" };

  if (field.active) {
    return { ok: false as const, error: "Desative o campo antes de excluir" };
  }

  if (venue.fields.length <= 1) {
    return { ok: false as const, error: "Não é possível excluir o último campo" };
  }

  const [bookingsCount, seriesCount, classesCount] = await Promise.all([
    prisma.booking.count({ where: { fieldId } }),
    prisma.weeklySeries.count({ where: { fieldId } }),
    prisma.classGroup.count({ where: { fieldId } }),
  ]);

  if (bookingsCount > 0 || seriesCount > 0 || classesCount > 0) {
    return {
      ok: false as const,
      error:
        "Este espaço já possui histórico de reservas, mensalistas ou turmas. Mantenha-o desativado para preservar o histórico financeiro.",
    };
  }

  await prisma.field.delete({ where: { id: fieldId } });
  revalidatePath(`/a/${slug}/admin`);
  return { ok: true as const };
}

export async function changePasswordAction(formData: FormData) {
  const user = await getCurrentUser();
  if (!user) return { ok: false as const, error: "Não autorizado" };

  const parsed = changePasswordSchema.safeParse({
    currentPassword: formData.get("currentPassword"),
    newPassword: formData.get("newPassword"),
    confirmPassword: formData.get("confirmPassword"),
  });

  if (!parsed.success) {
    return { ok: false as const, error: parsed.error.errors[0]?.message || "Dados inválidos" };
  }

  const data = parsed.data;
  if (data.currentPassword === data.newPassword) {
    return { ok: false as const, error: "A nova senha deve ser diferente da atual" };
  }

  const full = await prisma.user.findUnique({ where: { id: user.id } });
  if (!full) return { ok: false as const, error: "Usuário não encontrado" };

  const matches = await bcrypt.compare(data.currentPassword, full.passwordHash);
  if (!matches) {
    return { ok: false as const, error: "Senha atual incorreta" };
  }

  const { sessionVersion } = await prisma.user.update({
    where: { id: user.id },
    data: {
      passwordHash: await bcrypt.hash(data.newPassword, 10),
      sessionVersion: { increment: 1 },
    },
    select: { sessionVersion: true },
  });

  const jar = await cookies();
  jar.set(USER_COOKIE, createUserSessionToken(user.id, sessionVersion), sessionCookieOptions());

  return { ok: true as const };
}

export async function logoutAction(_slug?: string) {
  const user = await getCurrentUser();
  if (user) await revokeUserSessions(user.id);
  const jar = await cookies();
  jar.delete(USER_COOKIE);
  revalidatePath("/");
}

export async function ensureDayAction(slug: string, date: string) {
  await assertVenue(slug, "manager");
  if (typeof date !== "string" || !isISODate(date)) {
    return { ok: false as const, error: "Data inválida" };
  }
  const venue = await prisma.venue.findUnique({ where: { slug } });
  if (!venue) return { ok: false as const, error: "Arena não encontrada" };
  await ensureWeeklyBookingsForDate(venue.id, date);
  const { ensureClassBookingsForDate } = await import("./classes");
  await ensureClassBookingsForDate(venue.id, date);
  await ensureDayUseBookingsForDate(venue.id, date);
  return { ok: true as const };
}
