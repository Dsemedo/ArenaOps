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
export const COMANDA_LINE_MAX_QUANTITY = 9_999;
export const SALE_ITEM_NAME_MAX = 60;
export const COMANDA_NAME_MAX = 60;
/** Limites de estoque e de cada entrada. */
export const STOCK_MAX = 99_999;
export const STOCK_ENTRY_MAX = 9_999;

export type SaleItemDTO = {
  id: string;
  name: string;
  priceCents: number;
  category: SaleCategory;
  active: boolean;
  /** null = não controla estoque */
  stock: number | null;
};

/** "12 em estoque" · "−3 em estoque" · null quando não controla */
export function stockLabel(stock: number | null): string | null {
  if (stock === null) return null;
  return `${stock < 0 ? `−${Math.abs(stock)}` : stock} em estoque`;
}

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
  /** Comanda avulsa (sem reserva): quem consumiu e o dia em que foi aberta */
  avulsa: { name: string; phone: string | null; date: string } | null;
  items: ComandaLineDTO[];
  totalCents: number;
};

export function comandaTitle(c: Pick<ComandaDTO, "ref" | "avulsa">): string {
  return c.ref?.title ?? c.avulsa?.name ?? "Comanda";
}

/** Resumo para a Agenda: chave = id da reserva ou `evento:<id>`. */
export type ComandaSummary = { id: string; status: "open" | "closed"; totalCents: number };

export function linesTotal(lines: { unitPriceCents: number; quantity: number }[]): number {
  return lines.reduce((sum, l) => sum + l.unitPriceCents * l.quantity, 0);
}
