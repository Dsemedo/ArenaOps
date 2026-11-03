export const PAYMENT_METHODS = [
  { value: "unpaid", label: "A combinar" },
  { value: "pix", label: "Pix" },
  { value: "mercadopago", label: "Mercado Pago" },
  { value: "cash", label: "Dinheiro" },
  { value: "card", label: "Cartão" },
  { value: "transfer", label: "Transferência" },
] as const;

export type PaymentMethod = (typeof PAYMENT_METHODS)[number]["value"];

export function paymentMethodLabel(value: string | null | undefined): string {
  return PAYMENT_METHODS.find((m) => m.value === value)?.label ?? "A combinar";
}
