/** CSV para abrir no Excel em português: ";" entre colunas, vírgula decimal e BOM para os acentos. */

const FORMULA_START = /^[=+\-@\t\r]/;

/** Texto vira célula entre aspas; começo de fórmula ganha apóstrofo para o Excel não executar nada. */
export function csvCell(value: string | number | null | undefined): string {
  if (value === null || value === undefined) return "";
  if (typeof value === "number") return Number.isFinite(value) ? String(value).replace(".", ",") : "";
  const safe = FORMULA_START.test(value) ? `'${value}` : value;
  return `"${safe.replace(/"/g, '""')}"`;
}

export function toCsv(rows: (string | number | null | undefined)[][]): string {
  return `\uFEFF${rows.map((r) => r.map(csvCell).join(";")).join("\r\n")}\r\n`;
}
