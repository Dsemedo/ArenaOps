export const MAX_HOURLY_PRICE_CENTS = 1_000_000;

export function formatBRL(cents: number): string {
  return new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" }).format(cents / 100);
}

/** "100", "120,50" ou "120.50" → centavos. Vazio → null. Inválido → undefined. */
export function parseBRLToCents(input: string): number | null | undefined {
  const value = input.trim().replace(/^R\$\s*/i, "");
  if (value === "") return null;
  const match = /^(\d{1,5})(?:[.,](\d{1,2}))?$/.exec(value);
  if (!match) return undefined;
  const cents = Number(match[1]) * 100 + Number((match[2] ?? "0").padEnd(2, "0"));
  if (cents <= 0 || cents > MAX_HOURLY_PRICE_CENTS) return undefined;
  return cents;
}

export function centsToInput(cents: number | null): string {
  if (cents === null) return "";
  return cents % 100 === 0 ? String(cents / 100) : (cents / 100).toFixed(2).replace(".", ",");
}

export function priceForDuration(hourlyPriceCents: number | null, minutes: number): number | null {
  if (hourlyPriceCents === null) return null;
  return Math.round((hourlyPriceCents * minutes) / 60);
}
