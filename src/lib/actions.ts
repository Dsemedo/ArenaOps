"use server";

import { revalidatePath } from "next/cache";
import bcrypt from "bcryptjs";
import { prisma } from "./db";
import {
  bookingSchema,
  changePasswordSchema,
  createVenueSchema,
  fieldSchema,
  slugify,
  updateBookingSchema,
  updateWeeklySeriesSchema,
  venueSettingsSchema,
} from "./validators";
import { createBookingAtomic, updateBookingAtomic } from "./bookings";
import { ensureWeeklyBookingsForDate } from "./weekly";
import {
  USER_COOKIE,
  createUserSessionToken,
  getCurrentUser,
  requireVenueAccess,
  sessionCookieOptions,
  type VenueRole,
} from "./auth";
import { cookies } from "next/headers";

async function assertVenue(slug: string, minimum: VenueRole = "manager") {
  return requireVenueAccess(slug, minimum);
}

export async function createVenueAction(formData: FormData) {
  const parsed = createVenueSchema.safeParse({
    name: formData.get("name"),
    slug: formData.get("slug") || slugify(String(formData.get("name") || "")),
    fieldsCount: formData.get("fieldsCount"),
    openHour: formData.get("openHour"),
    closeHour: formData.get("closeHour"),
    phone: formData.get("phone") || undefined,
    address: formData.get("address") || undefined,
    ownerName: formData.get("ownerName"),
    ownerEmail: String(formData.get("ownerEmail") || "")
      .trim()
      .toLowerCase(),
    ownerPassword: formData.get("ownerPassword"),
  });

  if (!parsed.success) {
    return { ok: false as const, error: parsed.error.errors[0]?.message || "Dados inválidos" };
  }

  const data = parsed.data;
  if (data.closeHour <= data.openHour) {
    return { ok: false as const, error: "Horário de fechamento deve ser após a abertura" };
  }

  const existing = await prisma.venue.findUnique({ where: { slug: data.slug } });
  if (existing) {
    return { ok: false as const, error: "Este slug já está em uso" };
  }

  const emailTaken = await prisma.user.findUnique({ where: { email: data.ownerEmail } });
  if (emailTaken) {
    return {
      ok: false as const,
      error: "Este e-mail já tem conta. Entre com ele ou use outro e-mail.",
    };
  }

  const passwordHash = await bcrypt.hash(data.ownerPassword, 10);
  const fields = Array.from({ length: data.fieldsCount }, (_, i) => ({
    name: data.fieldsCount === 1 ? "Campo 1" : `Campo ${i + 1}`,
    sortOrder: i,
  }));

  const result = await prisma.$transaction(async (tx) => {
    const user = await tx.user.create({
      data: {
        name: data.ownerName,
        email: data.ownerEmail,
        passwordHash,
      },
    });

    const venue = await tx.venue.create({
      data: {
        name: data.name,
        slug: data.slug,
        phone: data.phone || null,
        address: data.address || null,
        openHour: data.openHour,
        closeHour: data.closeHour,
        fields: { create: fields },
        members: {
          create: {
            userId: user.id,
            role: "owner",
          },
        },
      },
    });

    return { user, venue };
  });

  const jar = await cookies();
  jar.set(USER_COOKIE, createUserSessionToken(result.user.id), sessionCookieOptions());

  return { ok: true as const, slug: result.venue.slug };
}

export async function createBookingAction(slug: string, formData: FormData) {
  await assertVenue(slug, "manager");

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
  if (data.mensalista) {
    await assertVenue(slug, "owner");
  }
  if (data.endMinute <= data.startMinute) {
    return { ok: false as const, error: "Fim deve ser depois do início" };
  }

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
  await assertVenue(slug, "manager");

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
  if (data.scope === "future") {
    await assertVenue(slug, "owner");
  }
  if (data.endMinute <= data.startMinute) {
    return { ok: false as const, error: "Fim deve ser depois do início" };
  }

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
  await assertVenue(slug, mode === "future" ? "owner" : "manager");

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
  });

  if (!parsed.success) {
    return { ok: false as const, error: parsed.error.errors[0]?.message || "Dados inválidos" };
  }

  const data = parsed.data;
  if (data.closeHour <= data.openHour) {
    return { ok: false as const, error: "Fechamento deve ser após abertura" };
  }

  await prisma.venue.update({
    where: { slug },
    data: {
      name: data.name,
      phone: data.phone || null,
      address: data.address || null,
      openHour: data.openHour,
      closeHour: data.closeHour,
    },
  });

  revalidatePath(`/a/${slug}/admin`);
  return { ok: true as const };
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
  const venue = await prisma.venue.findUnique({ where: { slug } });
  if (!venue) return;
  await ensureWeeklyBookingsForDate(venue.id, date);
}
