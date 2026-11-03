/**
 * Modo de cobrança na reserva pelo link.
 * Pix estático e Mercado Pago são exclusivos — nunca os dois ao mesmo tempo.
 */

export const PUBLIC_CHARGE_MODES = ["none", "pix_static", "mercadopago"] as const;

export type PublicChargeMode = (typeof PUBLIC_CHARGE_MODES)[number];

export function isPublicChargeMode(value: unknown): value is PublicChargeMode {
  return typeof value === "string" && (PUBLIC_CHARGE_MODES as readonly string[]).includes(value);
}

export function publicChargeModeOf(value: unknown): PublicChargeMode {
  return isPublicChargeMode(value) ? value : "none";
}

export function publicChargeModeLabel(mode: PublicChargeMode): string {
  switch (mode) {
    case "pix_static":
      return "Pix estático";
    case "mercadopago":
      return "Mercado Pago";
    default:
      return "Sem cobrança online";
  }
}

/** Status de pagamento da reserva (campo Booking.paymentStatus). */
export const BOOKING_PAYMENT_STATUSES = ["not_required", "awaiting_payment", "paid", "failed"] as const;

export type BookingPaymentStatus = (typeof BOOKING_PAYMENT_STATUSES)[number];

export function isBookingPaymentStatus(value: unknown): value is BookingPaymentStatus {
  return typeof value === "string" && (BOOKING_PAYMENT_STATUSES as readonly string[]).includes(value);
}

export function bookingPaymentStatusLabel(status: string | null | undefined): string {
  switch (status) {
    case "awaiting_payment":
      return "Aguardando pagamento";
    case "paid":
      return "Pago";
    case "failed":
      return "Pagamento falhou";
    default:
      return "Sem cobrança online";
  }
}
