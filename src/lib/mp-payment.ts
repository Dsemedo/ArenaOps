import { prisma } from "./db";
import { decryptSecret } from "./secret-crypto";
import { fetchMpPayment, searchMpPaymentsByExternalReference, type MpPayment } from "./mercadopago";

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
      status: true,
      paymentStatus: true,
      mpPaymentId: true,
      ownerConfirmedAt: true,
      paymentMethod: true,
      priceCents: true,
    },
  });
  if (!booking) return { ok: false, error: "Reserva não encontrada" };
  if (booking.status === "cancelled") return { ok: true, changed: false };

  // Qualquer pagamento da conta da arena pode ser apontado na URL de retorno: só vale o desta reserva.
  if (payment.external_reference !== bookingId) {
    return { ok: false, error: "Pagamento não corresponde a esta reserva" };
  }

  const paymentId = String(payment.id);
  const status = payment.status;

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
