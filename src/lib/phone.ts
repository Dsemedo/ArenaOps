/** Código do Brasil: padrão de todo telefone que não começa com "+" e outro código. */
export const BRAZIL_DDI = "55";
/** E.164: até 15 dígitos com o código do país. */
const INTL_MAX_DIGITS = 15;
const INTL_MIN_DIGITS = 8;

export type ParsedPhone =
  /** Brasil: DDD + número, sem o 55 (pode estar incompleto enquanto a pessoa digita). */
  | { kind: "br"; national: string }
  /** Outro país: código do país + número, só dígitos. */
  | { kind: "intl"; digits: string };

/**
 * Lê o que foi digitado ou colado. "+55 62 99999-9999", "5562999999999", "062 99999-9999" e
 * "(62) 99999-9999" são o mesmo número brasileiro; "+1 415 555 2671" é de outro país.
 */
export function parsePhone(input: string | null | undefined): ParsedPhone {
  const raw = (input ?? "").trim();
  let digits = raw.replace(/\D/g, "");
  if (raw.startsWith("+")) {
    if (!digits.startsWith(BRAZIL_DDI)) return { kind: "intl", digits };
    digits = digits.slice(BRAZIL_DDI.length);
  } else if ((digits.length === 12 || digits.length === 13) && digits.startsWith(BRAZIL_DDI)) {
    // Só com 12 ou 13 dígitos o 55 é o código do país; com 10 ou 11 é o DDD 55 (RS).
    digits = digits.slice(BRAZIL_DDI.length);
  }
  return { kind: "br", national: digits.replace(/^0+/, "") };
}

/** Máscara BR: (XX) XXXX-XXXX ou (XX) XXXXX-XXXX, a partir dos dígitos nacionais. */
export function formatNationalBR(national: string): string {
  const digits = national.replace(/\D/g, "").slice(0, 11);
  if (digits.length === 0) return "";
  if (digits.length <= 2) return `(${digits}`;
  if (digits.length <= 6) return `(${digits.slice(0, 2)}) ${digits.slice(2)}`;
  if (digits.length <= 10) {
    return `(${digits.slice(0, 2)}) ${digits.slice(2, 6)}-${digits.slice(6)}`;
  }
  return `(${digits.slice(0, 2)}) ${digits.slice(2, 7)}-${digits.slice(7)}`;
}

/** Máscara do campo: aceita o número colado com +55 (o 55 sai, o resto é formatado). */
export function formatPhoneBR(input: string): string {
  const p = parsePhone(input);
  return p.kind === "br" ? formatNationalBR(p.national) : `+${p.digits.slice(0, INTL_MAX_DIGITS)}`;
}

/**
 * Como o telefone é gravado: Brasil "(62) 99999-9999" (o formato de sempre, que reservas,
 * avisos e o limite do link comparam) e outro país "+14155552671". O que não é telefone
 * válido fica como veio (números de preenchimento continuam aceitos no painel).
 */
export function canonicalPhone(input: string | null | undefined): string {
  const p = parsePhone(input);
  if (p.kind === "intl") {
    return p.digits.length >= INTL_MIN_DIGITS && p.digits.length <= INTL_MAX_DIGITS
      ? `+${p.digits}`
      : (input ?? "").trim();
  }
  return p.national.length === 10 || p.national.length === 11 ? formatNationalBR(p.national) : (input ?? "").trim();
}

/** Chave do telefone: dígitos nacionais (Brasil) ou "+" e dígitos (outro país); null se inválido. */
export function phoneKey(input: string | null | undefined): string | null {
  const p = parsePhone(input);
  if (p.kind === "intl") {
    return p.digits.length >= INTL_MIN_DIGITS && p.digits.length <= INTL_MAX_DIGITS ? `+${p.digits}` : null;
  }
  return p.national.length === 10 || p.national.length === 11 ? p.national : null;
}

export function phoneDigits(input: string): string {
  return input.replace(/\D/g, "");
}
