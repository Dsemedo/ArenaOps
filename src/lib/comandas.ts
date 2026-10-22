import { PAYMENT_METHODS } from "./payment";

export const SALE_CATEGORIES = ["bebida", "comida", "outro"] as const;
export type SaleCategory = (typeof SALE_CATEGORIES)[number];

export const SALE_CATEGORY_LABEL: Record<SaleCategory, string> = {
  bebida: "Bebidas",
  comida: "Comidas",
  outro: "Outros",
};

export function saleCategoryOf(value: string): SaleCategory {
  return (SALE_CATEGORIES as readonly string[]).includes(value) ? (value as SaleCategory) : "outro";
}

/** Fechar comanda exige saber como foi pago; "a combinar" não vale. */
export const COMANDA_PAYMENT_METHODS = PAYMENT_METHODS.filter((m) => m.value !== "unpaid");
export const COMANDA_MAX_QUANTITY = 99;
export const SALE_ITEM_NAME_MAX = 60;

export type SaleItemDTO = {
  id: string;
  name: string;
  priceCents: number;
  category: SaleCategory;
  active: boolean;
};

export type ComandaLineDTO = {
  id: string;
  name: string;
  unitPriceCents: number;
  quantity: number;
};

export type ComandaDTO = {
  id: string;
  status: "open" | "closed";
  paymentMethod: string | null;
  bookingId: string | null;
  eventId: string | null;
  /** De onde veio: reserva (responsável) ou evento (nome do evento) */
  ref: { title: string; date: string; startMinute: number; endMinute: number; fieldNames: string } | null;
  items: ComandaLineDTO[];
  totalCents: number;
};

/** Resumo para a Agenda: chave = id da reserva ou `evento:<id>`. */
export type ComandaSummary = { id: string; status: "open" | "closed"; totalCents: number };

export function linesTotal(lines: { unitPriceCents: number; quantity: number }[]): number {
  return lines.reduce((sum, l) => sum + l.unitPriceCents * l.quantity, 0);
}
