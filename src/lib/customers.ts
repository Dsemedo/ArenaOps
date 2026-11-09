/** Aba Clientes: tipos e regras sem acesso ao banco (usados no servidor e no navegador). */
import type { StudentStatus } from "./class-billing";

/** Próximas reservas mostradas na ficha. */
export const CUSTOMER_UPCOMING = 4;
/** Reservas anteriores por página na ficha ("ver mais" mostra outras tantas). */
export const CUSTOMER_HISTORY_PAGE = 10;
export const CUSTOMER_KEY_MAX = 200;

export function normalizeCustomerName(name: string): string {
  return name
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .trim()
    .toLowerCase()
    .replace(/\s+/g, " ");
}

/**
 * Telefone que identifica o cliente: só dígitos, sem o 55 do país (12 ou 13 dígitos) e sem
 * zeros à esquerda. Vale com 10 ou 11 dígitos; senão null. Mesma regra de pg_temp.phone_key
 * em prisma/sql/20261108_customers.sql.
 */
export function normalizePhone(phone: string | null | undefined): string | null {
  let digits = (phone ?? "").replace(/\D/g, "");
  if ((digits.length === 12 || digits.length === 13) && digits.startsWith("55")) digits = digits.slice(2);
  digits = digits.replace(/^0+/, "");
  return digits.length === 10 || digits.length === 11 ? digits : null;
}

/**
 * Sem cadastro (telefone inválido ou genérico), cliente = telefone + nome. Só o telefone não
 * basta: há arenas que usam o mesmo número de preenchimento para clientes diferentes.
 */
export function customerKeyOf(phone: string, name: string): string {
  return `${phone.replace(/\D/g, "")}|${normalizeCustomerName(name)}`;
}

export const CUSTOMER_NAME_MAX = 80;
/** Palavra que o dono digita para confirmar a exclusão (conferida também no servidor). */
export const DELETE_CONFIRM_WORD = "EXCLUIR";

/** Nome gravado no histórico de quem foi excluído (o telefone fica vazio). */
export const DELETED_CUSTOMER_NAME = "Cliente excluído";

export function isDeletedCustomer(name: string | null | undefined, phone: string | null | undefined): boolean {
  return name === DELETED_CUSTOMER_NAME && !(phone ?? "").replace(/\D/g, "");
}

/** Chave de quem tem cadastro (tabela Customer); a chave sem cadastro começa por dígitos ou "|". */
export const CUSTOMER_RECORD_PREFIX = "c|";

export function customerRecordKey(customerId: string): string {
  return CUSTOMER_RECORD_PREFIX + customerId;
}

/** Com 1 dígito quase todo telefone bate (todo celular tem 9). */
const PHONE_SEARCH_MIN_DIGITS = 2;

/** Busca por nome ou por qualquer pedaço do telefone, escrito com ou sem +55, DDD com zero, traços e espaços. */
export function matchesCustomerSearch(c: { name: string; phone: string }, query: string): boolean {
  const q = query.trim();
  if (!q) return true;
  const digits = q.replace(/\D/g, "");
  if (digits.length >= PHONE_SEARCH_MIN_DIGITS) {
    const phone = c.phone.replace(/\D/g, "");
    const national = normalizePhone(c.phone) ?? phone;
    // "55" no começo pode ser o código do país ou o DDD 55: tenta com e sem.
    const variants = [digits, digits.replace(/^0+/, "")];
    if (digits.startsWith("55")) variants.push(digits.slice(2).replace(/^0+/, ""));
    if (variants.some((d) => d.length >= PHONE_SEARCH_MIN_DIGITS && (national.includes(d) || phone.includes(d)))) {
      return true;
    }
  }
  return normalizeCustomerName(c.name).includes(normalizeCustomerName(q));
}

/** Aviso na Agenda: o que aconteceu na última reserva anterior da pessoa. */
export type CustomerFlag = { kind: "notRealized" | "cancelled"; date: string };

export type CustomerListItem = {
  key: string;
  name: string;
  phone: string;
  /** Reservas que já aconteceram, sem as canceladas e as "não pagou / não veio". */
  realized: number;
  /** Última reserva confirmada que já terminou. */
  lastDate: string | null;
  /** Próxima reserva confirmada já criada na Agenda. */
  nextDate: string | null;
  mensalista: boolean;
  /** Matriculado numa turma cobrada pela arena. */
  aluno: boolean;
};

/** Ficha do cliente: matrícula numa turma cobrada pela arena. */
export type CustomerClassRow = {
  className: string;
  active: boolean;
  endedOn: string | null;
  planMonths: number | null;
  priceCents: number | null;
  paymentMethod: string | null;
  nextDueDate: string | null;
  status: StudentStatus;
  payments: {
    paidOn: string;
    amountCents: number;
    method: string;
    periodStart: string;
    periodEnd: string;
    partial: boolean;
    voided: boolean;
  }[];
};

export type CustomerBookingStatus = "upcoming" | "realized" | "notRealized" | "cancelled";

export type CustomerBookingRow = {
  date: string;
  startMinute: number;
  endMinute: number;
  fieldName: string;
  priceCents: number | null;
  /** Valor calculado pelo preço/hora do espaço, sem valor gravado na reserva. */
  estimated: boolean;
  paymentMethod: string;
  mensalista: boolean;
  status: CustomerBookingStatus;
  /** Cancelada: customer | arena; null = sem essa informação */
  cancelledBy: string | null;
  /** Total da comanda fechada da reserva. */
  comandaCents: number | null;
};

export type CustomerDetail = {
  key: string;
  name: string;
  phone: string;
  mensalistas: { fieldName: string; weekday: number; startMinute: number; endMinute: number }[];
  /** Primeira reserva (sem contar canceladas). */
  firstDate: string | null;
  /** Espaço com mais reservas realizadas. */
  favoriteField: string | null;
  stats: {
    realized: number;
    reservedCents: number;
    notRealized: number;
    cancelled: number;
    /** null = módulo Comandas desligado */
    consumoCents: number | null;
    comandas: number;
    /** Mensalidades pagas nas turmas (parciais pelo valor pago, sem os lançamentos desfeitos). */
    mensalidadesCents: number;
  };
  upcoming: CustomerBookingRow[];
  history: CustomerBookingRow[];
  classes: CustomerClassRow[];
  /** Hoje no fuso da arena (rótulo "vence em N dias"). */
  today: string;
};
