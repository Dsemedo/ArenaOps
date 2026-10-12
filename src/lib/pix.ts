export const PIX_KEY_TYPES = [
  { value: "cpf", label: "CPF" },
  { value: "cnpj", label: "CNPJ" },
  { value: "phone", label: "Celular" },
  { value: "email", label: "E-mail" },
  { value: "random", label: "Chave aleatória" },
] as const;

export type PixKeyType = (typeof PIX_KEY_TYPES)[number]["value"];

/** Limites do BR Code (EMV): nome do recebedor até 25 caracteres, cidade até 15. */
export const PIX_RECEIVER_NAME_MAX = 25;
export const PIX_CITY_MAX = 15;

export function isPixKeyType(value: unknown): value is PixKeyType {
  return PIX_KEY_TYPES.some((t) => t.value === value);
}

export function pixKeyTypeLabel(type: string | null | undefined): string {
  return PIX_KEY_TYPES.find((t) => t.value === type)?.label ?? "Chave";
}

function digits(value: string): string {
  return value.replace(/\D/g, "");
}

function isValidCpf(cpf: string): boolean {
  if (!/^\d{11}$/.test(cpf) || /^(\d)\1{10}$/.test(cpf)) return false;
  const calc = (len: number) => {
    let sum = 0;
    for (let i = 0; i < len; i++) sum += Number(cpf[i]) * (len + 1 - i);
    const rest = (sum * 10) % 11;
    return rest === 10 ? 0 : rest;
  };
  return calc(9) === Number(cpf[9]) && calc(10) === Number(cpf[10]);
}

function isValidCnpj(cnpj: string): boolean {
  if (!/^\d{14}$/.test(cnpj) || /^(\d)\1{13}$/.test(cnpj)) return false;
  const calc = (len: number) => {
    const weights = len === 12 ? [5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2] : [6, 5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2];
    const sum = weights.reduce((acc, w, i) => acc + Number(cnpj[i]) * w, 0);
    const rest = sum % 11;
    return rest < 2 ? 0 : 11 - rest;
  };
  return calc(12) === Number(cnpj[12]) && calc(13) === Number(cnpj[13]);
}

/**
 * Normaliza a chave no formato que o Pix espera (CPF/CNPJ só dígitos, celular +55…,
 * e-mail minúsculo, chave aleatória minúscula). `null` = chave inválida para o tipo.
 */
export function normalizePixKey(type: PixKeyType, raw: string): string | null {
  const value = raw.trim();
  switch (type) {
    case "cpf": {
      const d = digits(value);
      return isValidCpf(d) ? d : null;
    }
    case "cnpj": {
      const d = digits(value);
      return isValidCnpj(d) ? d : null;
    }
    case "phone": {
      let d = digits(value);
      if ((d.length === 12 || d.length === 13) && d.startsWith("55")) d = d.slice(2);
      if (!/^[1-9]{2}9\d{8}$/.test(d) && !/^[1-9]{2}[2-8]\d{7}$/.test(d)) return null;
      return `+55${d}`;
    }
    case "email": {
      const e = value.toLowerCase();
      return e.length <= 77 && /^[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}$/.test(e) ? e : null;
    }
    case "random": {
      const k = value.toLowerCase();
      return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(k) ? k : null;
    }
  }
}

/** Formata a chave para leitura (o "copiar" usa a chave normalizada). */
export function formatPixKey(type: string, key: string): string {
  if (type === "cpf" && /^\d{11}$/.test(key)) {
    return key.replace(/(\d{3})(\d{3})(\d{3})(\d{2})/, "$1.$2.$3-$4");
  }
  if (type === "cnpj" && /^\d{14}$/.test(key)) {
    return key.replace(/(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})/, "$1.$2.$3/$4-$5");
  }
  if (type === "phone") {
    const m = /^\+55(\d{2})(\d{4,5})(\d{4})$/.exec(key);
    if (m) return `(${m[1]}) ${m[2]}-${m[3]}`;
  }
  return key;
}

/** Texto aceito no BR Code: ASCII sem acentos, só letras, números e espaço. */
export function sanitizePixText(text: string, max: number): string {
  return text
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^A-Za-z0-9 ]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, max)
    .trim();
}

function tlv(id: string, value: string): string {
  return `${id}${String(value.length).padStart(2, "0")}${value}`;
}

/** CRC-16/CCITT-FALSE (polinômio 0x1021, início 0xFFFF), exigido no campo 63 do BR Code. */
export function crc16(payload: string): string {
  let crc = 0xffff;
  for (let i = 0; i < payload.length; i++) {
    crc ^= payload.charCodeAt(i) << 8;
    for (let b = 0; b < 8; b++) {
      crc = crc & 0x8000 ? ((crc << 1) ^ 0x1021) & 0xffff : (crc << 1) & 0xffff;
    }
  }
  return crc.toString(16).toUpperCase().padStart(4, "0");
}

/** "Pix copia e cola" estático (BR Code), com valor quando a reserva tem preço. */
export function buildPixCode(input: {
  key: string;
  receiverName: string;
  city: string;
  amountCents?: number | null;
}): string {
  const name = sanitizePixText(input.receiverName, PIX_RECEIVER_NAME_MAX) || "RECEBEDOR";
  const city = sanitizePixText(input.city, PIX_CITY_MAX) || "BRASIL";
  const amount =
    input.amountCents && input.amountCents > 0
      ? `${Math.floor(input.amountCents / 100)}.${String(input.amountCents % 100).padStart(2, "0")}`
      : null;

  const payload =
    tlv("00", "01") +
    tlv("26", tlv("00", "br.gov.bcb.pix") + tlv("01", input.key)) +
    tlv("52", "0000") +
    tlv("53", "986") +
    (amount ? tlv("54", amount) : "") +
    tlv("58", "BR") +
    tlv("59", name) +
    tlv("60", city) +
    tlv("62", tlv("05", "***")) +
    "6304";

  return payload + crc16(payload);
}
