"use server";

import { revalidatePath } from "next/cache";
import bcrypt from "bcryptjs";
import { prisma } from "./db";
import {
  bookingSchema,
  createVenueSchema,
  fieldSchema,
  slugify,
  venueSettingsSchema,
} from "./validators";
import { createBookingAtomic } from "./bookings";
import { ensureWeeklyBookingsForDate } from "./weekly";
import { getAdminSession } from "./auth";
import { createSessionToken, getSessionCookieName, sessionCookieOptions } from "./auth";
import { cookies } from "next/headers";

async function assertAdmin(slug: string) {
  const session = await getAdminSession(slug);
  if (!session) throw new Error("Não autorizado");
  return session;
}

export async function createVenueAction(formData: FormData) {
  const parsed = createVenueSchema.safeParse({
    name: formData.get("name"),
    slug: formData.get("slug") || slugify(String(formData.get("name") || "")),
    fieldsCount: formData.get("fieldsCount"),
    openHour: formData.get("openHour"),
    closeHour: formData.get("closeHour"),
    password: formData.get("password"),
    phone: formData.get("phone") || undefined,
    address: formData.get("address") || undefined,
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

  const passwordHash = await bcrypt.hash(data.password, 10);
  const fields = Array.from({ length: data.fieldsCount }, (_, i) => ({
    name: data.fieldsCount === 1 ? "Campo 1" : `Campo ${i + 1}`,
    sortOrder: i,
  }));

  const venue = await prisma.venue.create({
    data: {
      name: data.name,
      slug: data.slug,
      phone: data.phone || null,
      address: data.address || null,
      passwordHash,
      openHour: data.openHour,
      closeHour: data.closeHour,
      fields: { create: fields },
    },
  });

  const token = createSessionToken(venue.id, venue.slug);
  const jar = await cookies();
  jar.set(getSessionCookieName(venue.slug), token, sessionCookieOptions());

  return { ok: true as const, slug: venue.slug };
}

export async function createBookingAction(slug: string, formData: FormData) {
  await assertAdmin(slug);

  const parsed = bookingSchema.safeParse({
    fieldId: formData.get("fieldId"),
    date: formData.get("date"),
    startMinute: formData.get("startMinute"),
    endMinute: formData.get("endMinute"),
    customerName: formData.get("customerName") || undefined,
    responsibleName: formData.get("responsibleName"),
    customerPhone: formData.get("customerPhone"),
    notes: formData.get("notes") || undefined,
    mensalista: formData.get("mensalista") === "on" || formData.get("mensalista") === "true",
  });

  if (!parsed.success) {
    return { ok: false as const, error: parsed.error.errors[0]?.message || "Dados inválidos" };
  }

  const data = parsed.data;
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

export async function cancelBookingAction(
  slug: string,
  bookingId: string,
  mode: "this" | "future",
) {
  await assertAdmin(slug);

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

export async function updateVenueSettingsAction(slug: string, formData: FormData) {
  await assertAdmin(slug);

  const parsed = venueSettingsSchema.safeParse({
    name: formData.get("name"),
    phone: formData.get("phone") || undefined,
    address: formData.get("address") || undefined,
    openHour: formData.get("openHour"),
    closeHour: formData.get("closeHour"),
    slotMinutes: formData.get("slotMinutes"),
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
      slotMinutes: data.slotMinutes,
    },
  });

  revalidatePath(`/a/${slug}/admin`);
  return { ok: true as const };
}

export async function addFieldAction(slug: string, formData: FormData) {
  await assertAdmin(slug);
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
  await assertAdmin(slug);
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
  await assertAdmin(slug);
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
  await assertAdmin(slug);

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

export async function logoutAction(slug: string) {
  const jar = await cookies();
  jar.delete(getSessionCookieName(slug));
  revalidatePath(`/a/${slug}/admin`);
}

export async function ensureDayAction(slug: string, date: string) {
  const venue = await prisma.venue.findUnique({ where: { slug } });
  if (!venue) return;
  await ensureWeeklyBookingsForDate(venue.id, date);
}
