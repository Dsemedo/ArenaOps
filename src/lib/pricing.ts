/**
 * Tabela de preços por hora: faixas que valem a partir de uma hora do dia.
 * A reserva paga a faixa em que começa; sábado, domingo e feriado nacional usam o preço de fim de semana.
 */
import { nationalHoliday } from "./holidays";
import { weekdayOf } from "./time";
import { SAND_SPORTS, type SandSport } from "./ball-rental";
import { parseBRLToCents } from "./money";

/** Preços em centavos por hora; null = sem valor (a combinar, ou igual ao de segunda a sexta / ao avulso). */
export type PriceBand = {
  /** Hora em que a faixa começa (a primeira é 0) */
  from: number;
  weekday: number | null;
  weekend: number | null;
  mensalista: number | null;
};
export type PriceTable = PriceBand[];
/** Tabela de cada esporte de areia (vale para todas as quadras de areia). */
export type SandPrices = Partial<Record<SandSport, PriceTable>>;

export const PRICE_BANDS_MAX = 6;
export const PRICE_CENTS_MAX = 1_000_000;

function validCents(v: unknown): v is number | null {
  return v === null || (Number.isInteger(v) && (v as number) >= 0 && (v as number) <= PRICE_CENTS_MAX);
}

/** Lê uma tabela gravada; qualquer coisa fora do formato vira "sem tabela". */
export function parsePriceTable(raw: unknown): PriceTable | null {
  if (!Array.isArray(raw) || raw.length === 0 || raw.length > PRICE_BANDS_MAX) return null;
  const bands: PriceTable = [];
  for (const [i, b] of raw.entries()) {
    if (!b || typeof b !== "object") return null;
    const { from, weekday, weekend, mensalista } = b as Record<string, unknown>;
    if (!Number.isInteger(from) || (from as number) < 0 || (from as number) > 23) return null;
    if (i === 0 ? from !== 0 : (from as number) <= bands[i - 1].from) return null;
    if (!validCents(weekday) || !validCents(weekend) || !validCents(mensalista)) return null;
    bands.push({ from: from as number, weekday, weekend, mensalista });
  }
  return bands;
}

export function parseSandPrices(raw: unknown): SandPrices {
  if (!raw || typeof raw !== "object") return {};
  const out: SandPrices = {};
  for (const sport of SAND_SPORTS) {
    const table = parsePriceTable((raw as Record<string, unknown>)[sport]);
    if (table) out[sport] = table;
  }
  return out;
}

/** Faixa como vem da tela: valores digitados em reais ("60", "85,50", vazio). */
export type PriceRowInput = { from: number; weekday: string; weekend: string; mensalista: string };

const ROW_FIELDS = [
  ["weekday", "segunda a sexta"],
  ["weekend", "sábado, domingo e feriado"],
  ["mensalista", "mensalista"],
] as const;

/** Lê a tabela enviada pela tela (JSON de PriceRowInput[]); valores vazios ficam null. */
export function priceTableFromForm(
  raw: unknown,
): { ok: true; table: PriceTable } | { ok: false; error: string } {
  let rows: unknown;
  try {
    rows = typeof raw === "string" ? JSON.parse(raw) : null;
  } catch {
    rows = null;
  }
  if (!Array.isArray(rows) || rows.length === 0 || rows.length > PRICE_BANDS_MAX) {
    return { ok: false, error: "Tabela de preços inválida" };
  }
  const table: PriceTable = [];
  for (const [i, row] of rows.entries()) {
    const r = (row ?? {}) as Record<string, unknown>;
    const from = i === 0 ? 0 : r.from;
    if (!Number.isInteger(from) || (from as number) < 0 || (from as number) > 23) {
      return { ok: false, error: "Horário da faixa inválido" };
    }
    if (i > 0 && (from as number) <= table[i - 1].from) {
      return { ok: false, error: "As faixas precisam estar em ordem de horário, sem repetir" };
    }
    const band: PriceBand = { from: from as number, weekday: null, weekend: null, mensalista: null };
    for (const [key, label] of ROW_FIELDS) {
      const text = typeof r[key] === "string" ? (r[key] as string) : "";
      const cents = parseBRLToCents(text);
      if (cents === undefined || (cents !== null && cents > PRICE_CENTS_MAX)) {
        const when = i === 0 ? "" : ` (a partir das ${from}h)`;
        return { ok: false, error: `Valor de ${label}${when} inválido — use, por exemplo, 60 ou 85,50` };
      }
      band[key] = cents;
    }
    table.push(band);
  }
  return { ok: true, table };
}

/** Nenhum valor preenchido em nenhuma faixa. */
export function isEmptyTable(table: PriceTable): boolean {
  return table.every((b) => b.weekday === null && b.weekend === null && b.mensalista === null);
}

/** Sábado, domingo ou feriado nacional. */
export function isWeekendRate(dateISO: string): boolean {
  const wd = weekdayOf(dateISO);
  return wd === 0 || wd === 6 || nationalHoliday(dateISO) !== null;
}

export type RateInput = {
  /** Preço por hora do espaço (vale sem tabela) */
  hourlyPriceCents: number | null;
  table: PriceTable | null;
  startMinute: number;
  /** Fim de semana / feriado: data da reserva, ou o dia da semana do mensalista */
  weekendRate: boolean;
  mensalista: boolean;
};

/** Preço por hora que vale para a reserva; null = a combinar. */
export function hourlyRate(input: RateInput): number | null {
  if (!input.table) return input.hourlyPriceCents;
  const band =
    [...input.table].reverse().find((b) => b.from * 60 <= input.startMinute) ?? input.table[0];
  const base = input.weekendRate ? (band.weekend ?? band.weekday) : band.weekday;
  if (input.mensalista) return band.mensalista ?? base;
  return base;
}

/** Tabela que vale para o espaço: futebol pela tabela do campo, areia pela do esporte escolhido. */
export function tableFor(
  field: { category: string; priceTable: PriceTable | null },
  sandPrices: SandPrices,
  sandSport: string | null | undefined,
): PriceTable | null {
  if (field.category === "areia") {
    return sandSport && (SAND_SPORTS as readonly string[]).includes(sandSport)
      ? (sandPrices[sandSport as SandSport] ?? null)
      : null;
  }
  if (field.category === "futebol") return field.priceTable;
  return null;
}

/**
 * Como a arena cobra. Com o módulo "Preços detalhados", futebol e areia usam só as tabelas
 * (sem tabela = a combinar); sem o módulo, todo espaço usa o preço por hora. Espaço de evento
 * usa sempre o preço por hora.
 */
export type VenuePricing = { detailed: boolean; sandPrices: SandPrices };

export const SIMPLE_PRICING: VenuePricing = { detailed: false, sandPrices: {} };

/** Monta a regra da arena: as tabelas de areia só valem com o módulo ligado. */
export function venuePricing(detailed: boolean, rawSandPrices: unknown): VenuePricing {
  return detailed ? { detailed: true, sandPrices: parseSandPrices(rawSandPrices) } : SIMPLE_PRICING;
}

export function usesPriceTable(pricing: VenuePricing, category: string): boolean {
  return pricing.detailed && (category === "futebol" || category === "areia");
}

/** Valor da reserva pela duração (sem bola); null = a combinar. */
export function bookingPrice(
  field: { category: string; hourlyPriceCents: number | null; priceTable: PriceTable | null },
  pricing: VenuePricing,
  opts: {
    sandSport?: string | null;
    startMinute: number;
    endMinute: number;
    mensalista?: boolean;
  } & ({ date: string } | { weekday: number }),
): number | null {
  const minutes = Math.max(0, opts.endMinute - opts.startMinute);
  if (!usesPriceTable(pricing, field.category)) {
    return field.hourlyPriceCents === null ? null : Math.round((field.hourlyPriceCents * minutes) / 60);
  }
  const table = tableFor(field, pricing.sandPrices, opts.sandSport);
  if (!table) return null;
  const weekendRate =
    "date" in opts ? isWeekendRate(opts.date) : opts.weekday === 0 || opts.weekday === 6;
  const rate = hourlyRate({
    hourlyPriceCents: null,
    table,
    startMinute: opts.startMinute,
    weekendRate,
    mensalista: !!opts.mensalista,
  });
  if (rate === null) return null;
  return Math.round((rate * minutes) / 60);
}
