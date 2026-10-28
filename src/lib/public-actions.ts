"use server";

import { createHash, randomBytes } from "node:crypto";
import { revalidatePath } from "next/cache";
import { headers } from "next/headers";
import { prisma } from "./db";
import { clientIp, registerThrottledAction } from "./login-throttle";
import { createBookingAtomic } from "./bookings";
import { ensureWeeklyBookingsForDate } from "./weekly";
import { ensureClassBookingsForDate } from "./classes";
import { publicBookingSchema } from "./validators";
import { formatPhoneBR } from "./phone";
import { formatNotice, nowInArenaTimeZone } from "./time";
import { hoursOnDate, venueWeekHours } from "./venue-hours";
import { isFeatureEnabled } from "./features";
import { bookingPrice, parsePriceTable, venuePricing } from "./pricing";
import { isVenueModuleEnabled } from "./venue-modules";
import { buildPixCode, isPixKeyType } from "./pix";
import { resolveCourtExtras } from "./ball-rental";
import { fieldCategoryOf } from "./field-category";
import { publicSlotRules } from "./public-slot-rules";
import {
  PUBLIC_MAX_ATTEMPTS_PER_IP,
  PUBLIC_MAX_UPCOMING_PER_PHONE,
  PUBLIC_VENUE_BURST_LIMIT,
  PUBLIC_VENUE_BURST_WINDOW_MINUTES,
  isPublicBookingDate,
  isSlotBookableNow,
  isValidPublicRange,
} from "./public-booking";
import {
  NOTICE_PREVIOUS_DAY,
  NOTICE_SHIFTS,
  noticeForStart,
  shiftOfMinute,
  venueShiftNotice,
} from "./notice-shifts";

export type PublicBookingResult =
  | {
      ok: true;
      booking: {
        fieldName: string;
        date: string;
        startMinute: number;
        endMinute: number;
        priceCents: number | null;
        ballRentalCents: number | null;
        sandSport: string | null;
      };
      pix: { keyType: string; key: string; receiverName: string; code: string } | null;
      /** Código secreto para o aparelho do cliente consultar o status depois. */
      statusToken: string;
    }
  | { ok: false; error: string; slotTaken?: boolean };

export type PublicBookingStatus = {
  status: "pending" | "confirmed" | "cancelled" | "missing";
  fieldName?: string;
  date?: string;
  startMinute?: number;
  endMinute?: number;
};

const UNAVAILABLE = "Esta arena não está aceitando reservas pelo link no momento.";
const STATUS_TOKEN_RE = /^[A-Za-z0-9_-]{43}$/;
const MAX_STATUS_TOKENS = 10;

function hashStatusToken(token: string) {
  return createHash("sha256").update(token).digest("hex");
}

export async function createPublicBookingAction(
  slug: string,
  formData: FormData,
): Promise<PublicBookingResult> {
  // Honeypot: campo invisível que só bots preenchem.
  if (String(formData.get("website") || "").trim() !== "") {
    return { ok: false, error: "Não foi possível concluir a reserva." };
  }

  const parsed = publicBookingSchema.safeParse({
    fieldId: formData.get("fieldId"),
    date: formData.get("date"),
    startMinute: formData.get("startMinute"),
    durationMinutes: formData.get("durationMinutes"),
    responsibleName: formData.get("responsibleName"),
    customerPhone: formData.get("customerPhone"),
    notes: formData.get("notes") || undefined,
  });
  if (!parsed.success) {
    return { ok: false, error: parsed.error.errors[0]?.message || "Dados inválidos" };
  }
  const data = parsed.data;

  if (typeof slug !== "string" || !/^[a-z0-9-]{1,64}$/.test(slug)) {
    return { ok: false, error: UNAVAILABLE };
  }

  const venue = await prisma.venue.findUnique({
    where: { slug },
    include: { fields: true },
  });
  if (!venue || !venue.publicBookingEnabled || !isFeatureEnabled("publicBooking", slug)) {
    return { ok: false, error: UNAVAILABLE };
  }

  const field = venue.fields.find((f) => f.id === data.fieldId && f.active);
  if (!field) return { ok: false, error: "Campo indisponível" };

  const now = nowInArenaTimeZone();
  if (!isPublicBookingDate(data.date, now.date)) {
    return { ok: false, error: "Data fora do período de reservas" };
  }

  const category = fieldCategoryOf(field.category);
  const day = hoursOnDate(venueWeekHours(venue), data.date);
  if (!day) return { ok: false, error: "A arena não abre neste dia" };
  if (!isValidPublicRange(day.open, day.close, data.startMinute, data.durationMinutes, category, publicSlotRules(venue))) {
    return { ok: false, error: "Horário inválido" };
  }
  const slot = {
    startMinute: data.startMinute,
    endMinute: data.startMinute + data.durationMinutes,
  };
  const minNotice = noticeForStart(venueShiftNotice(venue), slot.startMinute);
  if (!isSlotBookableNow(data.date, slot.startMinute, now, minNotice)) {
    const shift = NOTICE_SHIFTS.find((s) => s.id === shiftOfMinute(slot.startMinute))!.label.toLowerCase();
    return {
      ok: false,
      error:
        minNotice === NOTICE_PREVIOUS_DAY
          ? `Reservas pelo link no turno da ${shift} precisam ser feitas até o dia anterior. Escolha outro horário.`
          : `Reservas pelo link no turno da ${shift} precisam de pelo menos ${formatNotice(minNotice)} de antecedência. Escolha outro horário.`,
    };
  }
  const extras = resolveCourtExtras(
    venue,
    category,
    formData.get("sandSport"),
    formData.get("ballRental") === "on",
  );
  if (!extras.ok) return { ok: false, error: extras.error };
  const { sandSport, ballRentalCents } = extras;
  // O valor sai da tabela no servidor (esporte, dia e horário de início), nunca do navegador.
  const fieldPriceCents = bookingPrice(
    { category: field.category, hourlyPriceCents: field.hourlyPriceCents, priceTable: parsePriceTable(field.priceTable) },
    venuePricing(await isVenueModuleEnabled(venue.id, "precos"), venue.sandPrices),
    { date: data.date, startMinute: slot.startMinute, endMinute: slot.endMinute, sandSport },
  );
  // Sem valor do campo, o total fica a combinar; a bola segue registrada à parte.
  const priceCents = fieldPriceCents === null ? null : fieldPriceCents + (ballRentalCents ?? 0);
  const pix =
    venue.pixKey && venue.pixKeyType && isPixKeyType(venue.pixKeyType)
      ? {
          keyType: venue.pixKeyType,
          key: venue.pixKey,
          receiverName: venue.pixReceiverName || venue.name,
          code: buildPixCode({
            key: venue.pixKey,
            receiverName: venue.pixReceiverName || venue.name,
            city: venue.pixCity || "",
            amountCents: priceCents,
          }),
        }
      : null;

  const ip = clientIp(await headers());
  if (ip && (await registerThrottledAction(`booking-ip:${ip}`, PUBLIC_MAX_ATTEMPTS_PER_IP)).throttled) {
    return {
      ok: false,
      error: "Muitas tentativas de reserva deste aparelho. Aguarde alguns minutos ou fale com a arena.",
    };
  }

  const phone = formatPhoneBR(data.customerPhone);
  const venueFieldIds = venue.fields.map((f) => f.id);
  const burstEnd = new Date();
  const burstStart = new Date(burstEnd.getTime() - PUBLIC_VENUE_BURST_WINDOW_MINUTES * 60_000);

  const [upcomingForPhone, recentBurst] = await Promise.all([
    prisma.booking.count({
      where: {
        fieldId: { in: venueFieldIds },
        source: "public",
        status: "confirmed",
        customerPhone: phone,
        date: { gte: now.date },
      },
    }),
    prisma.booking.count({
      where: {
        fieldId: { in: venueFieldIds },
        source: "public",
        // Teto em "agora": createdAt no futuro (dados importados) não pode travar a arena.
        createdAt: { gte: burstStart, lte: burstEnd },
      },
    }),
  ]);

  if (upcomingForPhone >= PUBLIC_MAX_UPCOMING_PER_PHONE) {
    return {
      ok: false,
      error: `Este telefone já tem ${PUBLIC_MAX_UPCOMING_PER_PHONE} reservas futuras nesta arena. Fale com a arena para marcar mais.`,
    };
  }
  if (recentBurst >= PUBLIC_VENUE_BURST_LIMIT) {
    return {
      ok: false,
      error: "Muitas reservas em pouco tempo. Tente novamente em alguns minutos.",
    };
  }

  // Mensalistas e turmas do dia precisam existir antes, senão o link "roubaria" o horário fixo.
  await ensureWeeklyBookingsForDate(venue.id, data.date);
  await ensureClassBookingsForDate(venue.id, data.date);

  const statusToken = randomBytes(32).toString("base64url");

  try {
    await createBookingAtomic({
      fieldId: field.id,
      date: data.date,
      startMinute: slot.startMinute,
      endMinute: slot.endMinute,
      responsibleName: data.responsibleName,
      customerPhone: phone,
      notes: data.notes || null,
      paymentMethod: pix ? "pix" : "unpaid",
      recurrence: "none",
      source: "public",
      priceCents,
      ballRentalCents,
      sandSport,
      publicTokenHash: hashStatusToken(statusToken),
    });
  } catch (err) {
    if (err instanceof Error && err.message === "CONFLICT") {
      return {
        ok: false,
        slotTaken: true,
        error: "Esse horário acabou de ser reservado. Escolha outro.",
      };
    }
    if (err instanceof Error && err.message === "CLOSED") {
      return {
        ok: false,
        slotTaken: true,
        error: "Esse horário não está mais disponível. Escolha outro.",
      };
    }
    console.error("Public booking failed:", err);
    return { ok: false, error: "Não foi possível concluir a reserva. Tente novamente." };
  }

  revalidatePath(`/a/${slug}/admin`);
  revalidatePath(`/a/${slug}/reservar`);

  return {
    ok: true,
    booking: {
      fieldName: field.name,
      date: data.date,
      startMinute: slot.startMinute,
      endMinute: slot.endMinute,
      priceCents,
      ballRentalCents,
      sandSport,
    },
    pix,
    statusToken,
  };
}

/**
 * Status das reservas feitas neste aparelho. Só quem tem o código recebido ao reservar
 * consegue consultar; a resposta não traz nome nem telefone.
 */
export async function getPublicBookingStatusesAction(
  slug: string,
  tokens: unknown,
): Promise<Record<string, PublicBookingStatus>> {
  if (typeof slug !== "string" || !/^[a-z0-9-]{1,64}$/.test(slug)) return {};
  if (!Array.isArray(tokens)) return {};
  const valid = Array.from(
    new Set(tokens.filter((t): t is string => typeof t === "string" && STATUS_TOKEN_RE.test(t))),
  ).slice(0, MAX_STATUS_TOKENS);
  if (valid.length === 0) return {};

  const byHash = new Map(valid.map((t) => [hashStatusToken(t), t]));
  const rows = await prisma.booking.findMany({
    where: {
      publicTokenHash: { in: Array.from(byHash.keys()) },
      source: "public",
      field: { venue: { slug } },
    },
    select: {
      publicTokenHash: true,
      date: true,
      startMinute: true,
      endMinute: true,
      status: true,
      ownerConfirmedAt: true,
      field: { select: { name: true } },
    },
  });

  const result: Record<string, PublicBookingStatus> = {};
  for (const token of valid) result[token] = { status: "missing" };
  for (const row of rows) {
    const token = row.publicTokenHash ? byHash.get(row.publicTokenHash) : undefined;
    if (!token) continue;
    result[token] = {
      status:
        row.status === "cancelled" ? "cancelled" : row.ownerConfirmedAt ? "confirmed" : "pending",
      fieldName: row.field.name,
      date: row.date,
      startMinute: row.startMinute,
      endMinute: row.endMinute,
    };
  }
  return result;
}
