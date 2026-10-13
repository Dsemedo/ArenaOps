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
  venuePixSchema,
  venueSettingsSchema,
} from "./validators";
import { createBookingAtomic, updateBookingAtomic } from "./bookings";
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
import { LOGO_MAX_UPLOAD_BYTES, venueLogoUrl } from "./venue-logo";
import { processVenueLogo } from "./venue-logo-server";
import {
  PERFORMANCE_MAX_OFFSET,
  PERFORMANCE_MIN_OFFSET,
  getVenuePerformance,
} from "./performance";
import { hasEnded, nowInArenaTimeZone } from "./time";
import {
  USER_COOKIE,
  getCurrentUser,
  requireVenueAccess,
  type VenueRole,
} from "./auth";
import { cookies } from "next/headers";

async function assertVenue(slug: string, minimum: VenueRole = "manager") {
  return requireVenueAccess(slug, minimum);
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

export async function createBookingAction(slug: string, formData: FormData) {
  await assertVenue(slug, "owner");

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

  const openM = venue.openHour * 60;
  const closeM = venue.closeHour * 60;
  if (data.startMinute < openM || data.endMinute > closeM) {
    return { ok: false as const, error: "Fora do horário de funcionamento" };
  }

  try {
    if (data.mensalista) {
      const { getDay, parseISO } = await import("date-fns");
      const weekday = getDay(parseISO(data.date));
      const series = await prisma.weeklySeries.create({
        data: {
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
          active: true,
        },
      });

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
        recurrence: "weekly",
        seriesId: series.id,
      });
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
        recurrence: "none",
      });
    }
  } catch (err) {
    const msg = err instanceof Error ? err.message : "";
    if (msg === "CONFLICT") {
      return { ok: false as const, error: "Horário já ocupado neste campo" };
    }
    return { ok: false as const, error: msg || "Erro ao marcar" };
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

  const venue = await prisma.venue.findUnique({
    where: { id: booking.field.venueId },
    include: { fields: true },
  });
  if (!venue || venue.slug !== slug) {
    return { ok: false as const, error: "Não autorizado" };
  }

  const field = venue.fields.find((f) => f.id === data.fieldId);
  if (!field) return { ok: false as const, error: "Campo inválido" };

  const openM = venue.openHour * 60;
  const closeM = venue.closeHour * 60;
  if (data.startMinute < openM || data.endMinute > closeM) {
    return { ok: false as const, error: "Fora do horário de funcionamento" };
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
          notes: data.notes || null,
          paymentMethod: data.paymentMethod,
          priceCents: price.cents,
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
        });
      }
    }
  } catch (err) {
    const msg = err instanceof Error ? err.message : "";
    if (msg === "CONFLICT") {
      return { ok: false as const, error: "Horário já ocupado neste campo" };
    }
    return { ok: false as const, error: msg || "Erro ao atualizar" };
  }

  revalidatePath(`/a/${slug}/admin`);
  return { ok: true as const };
}

export async function cancelBookingAction(
  slug: string,
  bookingId: string,
  mode: "this" | "future",
) {
  await assertVenue(slug, "owner");

  const booking = await prisma.booking.findUnique({
    where: { id: bookingId },
    include: { field: true },
  });
  if (!booking) return { ok: false as const, error: "Reserva não encontrada" };

  const venue = await prisma.venue.findUnique({ where: { id: booking.field.venueId } });
  if (!venue || venue.slug !== slug) {
    return { ok: false as const, error: "Não autorizado" };
  }

  if (mode === "this" || !booking.seriesId) {
    await prisma.booking.update({
      where: { id: bookingId },
      data: { status: "cancelled" },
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

/** Dono confirma uma reserva feita pelo link; o cliente passa a ver "Confirmada". */
export async function confirmPublicBookingAction(slug: string, bookingId: string) {
  await assertVenue(slug, "owner");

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

/** Dono marca (ou desmarca) que o cliente não pagou ou não veio — tira o jogo do faturamento realizado. */
export async function setBookingNotRealizedAction(
  slug: string,
  bookingId: unknown,
  notRealized: unknown,
) {
  await assertVenue(slug, "owner");

  if (typeof bookingId !== "string" || !bookingId || typeof notRealized !== "boolean") {
    return { ok: false as const, error: "Pedido inválido" };
  }
  const booking = await prisma.booking.findUnique({
    where: { id: bookingId },
    select: {
      date: true,
      endMinute: true,
      status: true,
      field: { select: { venue: { select: { slug: true } } } },
    },
  });
  if (!booking || booking.field.venue.slug !== slug) {
    return { ok: false as const, error: "Reserva não encontrada" };
  }
  if (booking.status !== "confirmed") {
    return { ok: false as const, error: "Esta marcação foi cancelada" };
  }
  if (notRealized && !hasEnded(booking.date, booking.endMinute)) {
    return { ok: false as const, error: "Só dá para marcar depois do horário do jogo" };
  }

  await prisma.booking.update({
    where: { id: bookingId },
    data: { notRealizedAt: notRealized ? new Date() : null },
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
  await assertVenue(slug, "owner");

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

  const openM = venue.openHour * 60;
  const closeM = venue.closeHour * 60;
  if (data.startMinute < openM || data.endMinute > closeM) {
    return { ok: false as const, error: "Fora do horário de funcionamento" };
  }

  const { todayISO } = await import("./time");
  const today = todayISO();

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
      notes: data.notes || null,
      paymentMethod: data.paymentMethod,
      priceCents: price.cents,
      active: true,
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

  const openM = venue.openHour * 60;
  const closeM = venue.closeHour * 60;
  if (data.startMinute < openM || data.endMinute > closeM) {
    return { ok: false as const, error: "Fora do horário de funcionamento" };
  }

  const { todayISO } = await import("./time");
  const today = todayISO();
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
        notes: data.notes || null,
        paymentMethod: data.paymentMethod,
        priceCents: price.cents,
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
        });
      }
    }
  } catch (err) {
    const msg = err instanceof Error ? err.message : "";
    if (msg === "CONFLICT") {
      return { ok: false as const, error: "Horário já ocupado neste campo" };
    }
    return { ok: false as const, error: msg || "Erro ao atualizar" };
  }

  revalidatePath(`/a/${slug}/admin`);
  return { ok: true as const };
}

export async function updateVenueSettingsAction(slug: string, formData: FormData) {
  await assertVenue(slug, "owner");

  const parsed = venueSettingsSchema.safeParse({
    name: formData.get("name"),
    phone: formData.get("phone") || undefined,
    address: formData.get("address") || undefined,
    openHour: formData.get("openHour"),
    closeHour: formData.get("closeHour"),
    publicMinNoticeMinutes: formData.get("publicMinNoticeMinutes") ?? undefined,
    publicBookingEnabled: formData.get("publicBookingEnabled"),
  });

  if (!parsed.success) {
    return { ok: false as const, error: parsed.error.errors[0]?.message || "Dados inválidos" };
  }

  const data = parsed.data;
  if (data.closeHour <= data.openHour) {
    return { ok: false as const, error: "Fechamento deve ser após abertura" };
  }

  const publicBookingAvailable = isFeatureEnabled("publicBooking", slug);
  if (publicBookingAvailable && data.publicMinNoticeMinutes === undefined) {
    return { ok: false as const, error: "Antecedência inválida" };
  }

  let pix: {
    pixKeyType: string | null;
    pixKey: string | null;
    pixReceiverName: string | null;
    pixCity: string | null;
  } | null = null;
  if (publicBookingAvailable) {
    const parsedPix = parseVenuePix(formData);
    if (!parsedPix.ok) return { ok: false as const, error: parsedPix.error };
    pix = parsedPix.data;
  }

  await prisma.venue.update({
    where: { slug },
    data: {
      name: data.name,
      phone: data.phone || null,
      address: data.address || null,
      openHour: data.openHour,
      closeHour: data.closeHour,
      ...(publicBookingAvailable
        ? {
            publicMinNoticeMinutes: data.publicMinNoticeMinutes,
            publicBookingEnabled: data.publicBookingEnabled,
            ...pix,
          }
        : {}),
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

/** Painel de desempenho (reservas, faturamento previsto e realizado) — só o dono. */
export async function getVenuePerformanceAction(slug: string, period: unknown, offset: unknown) {
  const access = await assertVenue(slug, "owner");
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
  const data = await getVenuePerformance(access.venueId, period, offset, nowInArenaTimeZone());
  if (!data) return { ok: false as const, error: "Arena não encontrada" };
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

export async function renameFieldAction(slug: string, fieldId: string, formData: FormData) {
  await assertVenue(slug, "owner");
  const parsed = fieldSchema.safeParse({ name: formData.get("name") });
  if (!parsed.success) {
    return { ok: false as const, error: "Nome inválido" };
  }

  const venue = await prisma.venue.findUnique({
    where: { slug },
    include: { fields: true },
  });
  if (!venue) return { ok: false as const, error: "Arena não encontrada" };
  if (!venue.fields.find((f) => f.id === fieldId)) {
    return { ok: false as const, error: "Campo não encontrado" };
  }

  await prisma.field.update({ where: { id: fieldId }, data: { name: parsed.data.name } });
  revalidatePath(`/a/${slug}/admin`);
  return { ok: true as const };
}

export async function updateFieldPriceAction(slug: string, fieldId: string, formData: FormData) {
  await assertVenue(slug, "owner");

  const raw = formData.get("hourlyPrice");
  const hourlyPriceCents = parseBRLToCents(typeof raw === "string" ? raw : "");
  if (hourlyPriceCents === undefined) {
    return { ok: false as const, error: "Valor inválido — use, por exemplo, 100 ou 120,50" };
  }

  const venue = await prisma.venue.findUnique({
    where: { slug },
    include: { fields: true },
  });
  if (!venue) return { ok: false as const, error: "Arena não encontrada" };
  if (!venue.fields.find((f) => f.id === fieldId)) {
    return { ok: false as const, error: "Campo não encontrado" };
  }

  await prisma.field.update({ where: { id: fieldId }, data: { hourlyPriceCents } });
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

  await prisma.user.update({
    where: { id: user.id },
    data: { passwordHash: await bcrypt.hash(data.newPassword, 10) },
  });

  return { ok: true as const };
}

export async function logoutAction(_slug?: string) {
  const jar = await cookies();
  jar.delete(USER_COOKIE);
  revalidatePath("/");
}

export async function ensureDayAction(slug: string, date: string) {
  await assertVenue(slug, "manager");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) {
    return { ok: false as const, error: "Data inválida" };
  }
  const venue = await prisma.venue.findUnique({ where: { slug } });
  if (!venue) return { ok: false as const, error: "Arena não encontrada" };
  await ensureWeeklyBookingsForDate(venue.id, date);
  return { ok: true as const };
}
