"use server";

import { createHash, randomBytes } from "node:crypto";
import { revalidatePath } from "next/cache";
import { headers } from "next/headers";
import { prisma } from "./db";
import { clientIp, registerThrottledAction } from "./login-throttle";
import { createBookingAtomic } from "./bookings";
import { ensureWeeklyBookingsForDate } from "./weekly";
import { ensureClassBookingsForDate } from "./classes";
import { ensureDayUseBookingsForDate } from "./day-use";
import { publicBookingSchema } from "./validators";
import { formatNotice, hasEnded, nowInArenaTimeZone } from "./time";
import { hoursOnDate, venueWeekHours } from "./venue-hours";
import { isFeatureEnabled } from "./features";
import { bookingPrice, parsePriceTable, venuePricing } from "./pricing";
import { isVenueModuleEnabled } from "./venue-modules";
import { buildPixCode, isPixKeyType } from "./pix";
import { resolveCourtExtras } from "./ball-rental";
import { fieldCategoryOf } from "./field-category";
import { publicSlotRules } from "./public-slot-rules";
import { publicChargeModeOf, type PublicChargeMode } from "./public-charge";
import { decryptSecret } from "./secret-crypto";
import {
  bookingCheckoutDescription,
  bookingCheckoutTitle,
  createCheckoutPreference,
} from "./mercadopago";
import { expireStaleMpBookingsForVenue } from "./mp-payment";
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
      /** Só no modo Pix estático. */
      pix: { keyType: string; key: string; receiverName: string; code: string } | null;
      /** Só no modo Mercado Pago — redirecionar o cliente. */
      checkoutUrl: string | null;
      chargeMode: PublicChargeMode;
      /** Código secreto para o aparelho do cliente consultar o status depois. */
      statusToken: string;
    }
  | { ok: false; error: string; slotTaken?: boolean };

export type PublicBookingStatus = {
  status: "pending" | "confirmed" | "cancelled" | "missing";
  paymentStatus?: string;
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
  const chargeMode = publicChargeModeOf(venue.publicChargeMode);

  if (chargeMode === "mercadopago") {
    if (!venue.mpAccessTokenEnc) {
      return { ok: false, error: "Esta arena ainda não terminou de configurar o pagamento online." };
    }
    if (priceCents === null || priceCents <= 0) {
      return {
        ok: false,
        error: "Esta arena ainda não definiu o valor deste horário. Fale com a arena para reservar.",
      };
    }
  }

  const usePixStatic =
    chargeMode === "pix_static" && venue.pixKey && venue.pixKeyType && isPixKeyType(venue.pixKeyType);
  const pix = usePixStatic
    ? {
        keyType: venue.pixKeyType!,
        key: venue.pixKey!,
        receiverName: venue.pixReceiverName || venue.name,
        code: buildPixCode({
          key: venue.pixKey!,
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

  const phone = data.customerPhone;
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
  await ensureDayUseBookingsForDate(venue.id, data.date);

  const statusToken = randomBytes(32).toString("base64url");
  const paymentMethod =
    chargeMode === "mercadopago" ? "mercadopago" : pix ? "pix" : "unpaid";
  const paymentStatus = chargeMode === "mercadopago" ? "awaiting_payment" : "not_required";

  let bookingId: string;
  try {
    const created = await createBookingAtomic({
      fieldId: field.id,
      date: data.date,
      startMinute: slot.startMinute,
      endMinute: slot.endMinute,
      responsibleName: data.responsibleName,
      customerPhone: phone,
      notes: data.notes || null,
      paymentMethod,
      paymentStatus,
      recurrence: "none",
      source: "public",
      priceCents,
      ballRentalCents,
      sandSport,
      publicTokenHash: hashStatusToken(statusToken),
    });
    bookingId = created.id;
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

  let checkoutUrl: string | null = null;
  if (chargeMode === "mercadopago") {
    let accessToken: string;
    try {
      accessToken = decryptSecret(venue.mpAccessTokenEnc!);
    } catch {
      await prisma.booking.update({
        where: { id: bookingId },
        data: { status: "cancelled", cancelledBy: "arena" },
      });
      return { ok: false, error: "Pagamento online indisponível no momento. Fale com a arena." };
    }

    const pref = await createCheckoutPreference({
      accessToken,
      bookingId,
      slug,
      statusToken,
      title: bookingCheckoutTitle({
        venueName: venue.name,
        fieldName: field.name,
        date: data.date,
        startMinute: slot.startMinute,
        endMinute: slot.endMinute,
      }),
      description: bookingCheckoutDescription(venue.name),
      priceCents: priceCents!,
      payerName: data.responsibleName,
      payerPhone: phone,
    });

    if (!pref.ok) {
      await prisma.booking.update({
        where: { id: bookingId },
        data: { status: "cancelled", cancelledBy: "arena" },
      });
      console.error("MP preference failed:", pref.error);
      return {
        ok: false,
        error: "Não foi possível abrir o pagamento. Tente novamente ou fale com a arena.",
      };
    }

    await prisma.booking.update({
      where: { id: bookingId },
      data: { mpPreferenceId: pref.data.id },
    });
    checkoutUrl = pref.data.checkoutUrl;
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
    checkoutUrl,
    chargeMode,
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

  const venue = await prisma.venue.findUnique({ where: { slug }, select: { id: true } });
  if (venue) await expireStaleMpBookingsForVenue(venue.id);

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
      paymentStatus: true,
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
      paymentStatus: row.paymentStatus,
      fieldName: row.field.name,
      date: row.date,
      startMinute: row.startMinute,
      endMinute: row.endMinute,
    };
  }
  return result;
}

/**
 * Gera um novo link de Checkout Pro para reserva ainda aguardando pagamento
 * (cliente voltou sem pagar ou o link expirou no MP).
 */
export async function recreatePublicCheckoutAction(
  slug: string,
  statusToken: unknown,
): Promise<{ ok: true; checkoutUrl: string } | { ok: false; error: string }> {
  if (typeof slug !== "string" || !/^[a-z0-9-]{1,64}$/.test(slug)) {
    return { ok: false, error: UNAVAILABLE };
  }
  if (typeof statusToken !== "string" || !STATUS_TOKEN_RE.test(statusToken)) {
    return { ok: false, error: "Reserva não encontrada." };
  }

  const booking = await prisma.booking.findFirst({
    where: {
      publicTokenHash: hashStatusToken(statusToken),
      source: "public",
      field: { venue: { slug } },
    },
    select: {
      id: true,
      status: true,
      notRealizedAt: true,
      paymentStatus: true,
      paymentMethod: true,
      priceCents: true,
      date: true,
      startMinute: true,
      endMinute: true,
      responsibleName: true,
      customerPhone: true,
      field: {
        select: {
          name: true,
          venue: {
            select: {
              id: true,
              name: true,
              publicChargeMode: true,
              mpAccessTokenEnc: true,
            },
          },
        },
      },
    },
  });

  if (!booking || booking.status === "cancelled" || booking.notRealizedAt !== null) {
    return { ok: false, error: "Reserva não encontrada." };
  }
  if (booking.paymentStatus === "paid") {
    return { ok: false, error: "Esta reserva já está paga." };
  }
  const now = nowInArenaTimeZone();
  if (hasEnded(booking.date, booking.endMinute, now)) {
    return { ok: false, error: "O horário desta reserva já passou." };
  }
  if (
    publicChargeModeOf(booking.field.venue.publicChargeMode) !== "mercadopago" ||
    !booking.field.venue.mpAccessTokenEnc
  ) {
    return { ok: false, error: "Pagamento online indisponível." };
  }
  if (booking.priceCents === null || booking.priceCents <= 0) {
    return { ok: false, error: "Valor da reserva indisponível." };
  }

  const ip = clientIp(await headers());
  if (ip && (await registerThrottledAction(`mp-retry-ip:${ip}`, PUBLIC_MAX_ATTEMPTS_PER_IP)).throttled) {
    return {
      ok: false,
      error: "Muitas tentativas de pagamento em pouco tempo. Aguarde alguns minutos.",
    };
  }

  let accessToken: string;
  try {
    accessToken = decryptSecret(booking.field.venue.mpAccessTokenEnc);
  } catch {
    return { ok: false, error: "Pagamento online indisponível." };
  }

  const pref = await createCheckoutPreference({
    accessToken,
    bookingId: booking.id,
    slug,
    statusToken,
    title: bookingCheckoutTitle({
      venueName: booking.field.venue.name,
      fieldName: booking.field.name,
      date: booking.date,
      startMinute: booking.startMinute,
      endMinute: booking.endMinute,
    }),
    description: bookingCheckoutDescription(booking.field.venue.name),
    priceCents: booking.priceCents,
    payerName: booking.responsibleName,
    payerPhone: booking.customerPhone,
    idempotencySuffix: String(Date.now()),
  });
  if (!pref.ok) return { ok: false, error: pref.error };

  await prisma.booking.update({
    where: { id: booking.id },
    data: {
      mpPreferenceId: pref.data.id,
      paymentStatus: "awaiting_payment",
      paymentMethod: "mercadopago",
    },
  });

  return { ok: true, checkoutUrl: pref.data.checkoutUrl };
}
