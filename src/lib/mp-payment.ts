import { prisma } from "./db";
import { decryptSecret } from "./secret-crypto";
import {
  MP_CHECKOUT_EXPIRE_MINUTES,
  fetchMpPayment,
  searchMpPaymentsByExternalReference,
  type MpPayment,
} from "./mercadopago";

/**
 * Cancela reservas do link público com checkout Mercado Pago abandonado há mais de
 * `MP_CHECKOUT_EXPIRE_MINUTES` sem confirmação do dono, liberando o horário na quadra.
 */
export async function expireStaleMpBookingsForVenue(venueId: string, now: Date = new Date()): Promise<number> {
  const cutoff = new Date(now.getTime() - MP_CHECKOUT_EXPIRE_MINUTES * 60_000);
  const res = await prisma.booking.updateMany({
    where: {
      field: { venueId },
      source: "public",
      status: "confirmed",
      paymentStatus: "awaiting_payment",
      ownerConfirmedAt: null,
      createdAt: { lt: cutoff },
    },
    data: {
      status: "cancelled",
      cancelledBy: "mp_expired",
    },
  });
  return res.count;
}

/**
 * Aplica o status de um pagamento do Mercado Pago na reserva.
 * Só confirma (ownerConfirmedAt) quando status = approved.
 * Idempotente: pagamento já processado não altera de novo.
 */
export async function applyMpPaymentToBooking(
  bookingId: string,
  payment: MpPayment,
): Promise<{ ok: true; changed: boolean } | { ok: false; error: string }> {
  const booking = await prisma.booking.findUnique({
    where: { id: bookingId },
    select: {
      id: true,
      fieldId: true,
      date: true,
      startMinute: true,
      endMinute: true,
      status: true,
      cancelledBy: true,
      paymentStatus: true,
      mpPaymentId: true,
      ownerConfirmedAt: true,
      paymentMethod: true,
      priceCents: true,
    },
  });
  if (!booking) return { ok: false, error: "Reserva não encontrada" };

  // Qualquer pagamento da conta da arena pode ser apontado na URL de retorno: só vale o desta reserva.
  if (payment.external_reference !== bookingId) {
    return { ok: false, error: "Pagamento não corresponde a esta reserva" };
  }

  const paymentId = String(payment.id);
  const status = payment.status;

  if (booking.status === "cancelled") {
    if (status === "approved") {
      const paidCents = Math.round((payment.transaction_amount ?? 0) * 100);
      if (booking.priceCents !== null && paidCents >= booking.priceCents) {
        if (booking.paymentStatus === "paid" && booking.mpPaymentId === paymentId) {
          return { ok: true, changed: false };
        }
        // Registra o pagamento aprovado para nunca perder o rastro financeiro; se expirou por tempo e o horário segue livre, reativa.
        const revived = await prisma.$transaction(async (tx) => {
          await tx.$queryRaw`SELECT id FROM "Field" WHERE id = ${booking.fieldId} FOR UPDATE`;
          let canRevive = booking.cancelledBy === "mp_expired";
          if (canRevive) {
            const others = await tx.booking.findMany({
              where: {
                fieldId: booking.fieldId,
                date: booking.date,
                status: "confirmed",
                NOT: { id: booking.id },
              },
              select: { startMinute: true, endMinute: true },
            });
            if (others.some((b) => booking.startMinute < b.endMinute && b.startMinute < booking.endMinute)) {
              canRevive = false;
            }
          }
          await tx.booking.update({
            where: { id: bookingId },
            data: {
              paymentStatus: "paid",
              mpPaymentId: paymentId,
              paidAt: new Date(),
              paymentMethod: booking.paymentMethod === "unpaid" ? "mercadopago" : booking.paymentMethod,
              ...(canRevive
                ? {
                    status: "confirmed",
                    cancelledBy: null,
                    ownerConfirmedAt: booking.ownerConfirmedAt ?? new Date(),
                  }
                : {}),
            },
          });
          return canRevive;
        });
        if (!revived) {
          console.warn("MP webhook: pagamento aprovado para reserva já cancelada", { bookingId, paymentId });
        }
        return { ok: true, changed: true };
      }
    }
    return { ok: true, changed: false };
  }

  if (status === "approved") {
    const paidCents = Math.round((payment.transaction_amount ?? 0) * 100);
    if (booking.priceCents === null || paidCents < booking.priceCents) {
      return { ok: false, error: "Valor pago menor que o da reserva" };
    }
    if (booking.paymentStatus === "paid" && booking.mpPaymentId === paymentId && booking.ownerConfirmedAt) {
      return { ok: true, changed: false };
    }
    await prisma.booking.update({
      where: { id: bookingId },
      data: {
        paymentStatus: "paid",
        mpPaymentId: paymentId,
        paidAt: new Date(),
        ownerConfirmedAt: booking.ownerConfirmedAt ?? new Date(),
        paymentMethod: booking.paymentMethod === "unpaid" ? "mercadopago" : booking.paymentMethod,
      },
    });
    return { ok: true, changed: true };
  }

  if (status === "rejected" || status === "cancelled" || status === "refunded" || status === "charged_back") {
    if (booking.paymentStatus === "paid") {
      // Já estava pago: não rebaixa automaticamente (chargeback exige olhar humano).
      return { ok: true, changed: false };
    }
    if (booking.paymentStatus === "failed" && booking.mpPaymentId === paymentId) {
      return { ok: true, changed: false };
    }
    await prisma.booking.update({
      where: { id: bookingId },
      data: {
        paymentStatus: "failed",
        mpPaymentId: paymentId,
      },
    });
    return { ok: true, changed: true };
  }

  // pending / in_process / in_mediation: mantém awaiting_payment
  if (booking.paymentStatus === "not_required" || booking.paymentStatus === "failed") {
    await prisma.booking.update({
      where: { id: bookingId },
      data: {
        paymentStatus: "awaiting_payment",
        mpPaymentId: paymentId,
      },
    });
    return { ok: true, changed: true };
  }

  return { ok: true, changed: false };
}

/** Carrega o token da arena dona da reserva. */
export async function venueMpTokenForBooking(bookingId: string): Promise<string | null> {
  const row = await prisma.booking.findUnique({
    where: { id: bookingId },
    select: {
      field: {
        select: {
          venue: { select: { publicChargeMode: true, mpAccessTokenEnc: true } },
        },
      },
    },
  });
  const venue = row?.field.venue;
  if (!venue?.mpAccessTokenEnc) return null;
  try {
    return decryptSecret(venue.mpAccessTokenEnc);
  } catch {
    return null;
  }
}

/**
 * Consulta o Mercado Pago e sincroniza a reserva.
 * Usado no webhook e na página de retorno (nunca confiar só na URL).
 */
export async function syncBookingPaymentFromMp(
  bookingId: string,
  paymentId?: string | null,
): Promise<{ ok: true; paymentStatus: string } | { ok: false; error: string }> {
  const token = await venueMpTokenForBooking(bookingId);
  if (!token) return { ok: false, error: "Mercado Pago não configurado para esta reserva" };

  let payment: MpPayment | null = null;

  if (paymentId) {
    const got = await fetchMpPayment(token, paymentId);
    if (!got.ok) return { ok: false, error: got.error };
    payment = got.data;
  } else {
    const search = await searchMpPaymentsByExternalReference(token, bookingId);
    if (!search.ok) return { ok: false, error: search.error };
    payment =
      search.data.find((p) => p.status === "approved") ||
      search.data[0] ||
      null;
  }

  if (!payment) {
    const booking = await prisma.booking.findUnique({
      where: { id: bookingId },
      select: { paymentStatus: true },
    });
    return { ok: true, paymentStatus: booking?.paymentStatus ?? "awaiting_payment" };
  }

  const applied = await applyMpPaymentToBooking(bookingId, payment);
  if (!applied.ok) return applied;

  const booking = await prisma.booking.findUnique({
    where: { id: bookingId },
    select: { paymentStatus: true },
  });
  return { ok: true, paymentStatus: booking?.paymentStatus ?? "awaiting_payment" };
}
