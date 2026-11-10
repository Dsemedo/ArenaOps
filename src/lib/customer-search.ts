import { prisma } from "./db";
import { canonicalPhone } from "./phone";
import { DELETED_CUSTOMER_NAME, normalizeCustomerName } from "./customers";

export type CustomerSuggestion = { name: string; phone: string };

/**
 * Quanto digitar antes de sugerir e quantos mostrar. O gerente não abre a aba Clientes: para ele a
 * sugestão pede mais caracteres e mostra menos nomes, para não virar uma forma de listar a base.
 */
export const SEARCH_RULES = {
  owner: { minLetters: 2, minDigits: 2, limit: 6 },
  manager: { minLetters: 3, minDigits: 4, limit: 5 },
} as const;

const ACCENTED = "áàâãäéèêëíìîïóòôõöúùûüçñ";
const PLAIN = "aaaaaeeeeiiiiooooouuuucn";

/** "(62) 98" → busca por telefone; "Ana" → busca por nome; curto demais → nada. */
export function searchTerm(query: string, isOwner: boolean): { kind: "phone" | "name"; value: string } | null {
  const rules = isOwner ? SEARCH_RULES.owner : SEARCH_RULES.manager;
  const q = query.trim();
  if (/^[\d\s()+\-.]+$/.test(q)) {
    let digits = q.replace(/\D/g, "");
    if (q.startsWith("+55") || (digits.length >= 12 && digits.startsWith("55"))) digits = digits.slice(2);
    return digits.length >= rules.minDigits ? { kind: "phone", value: digits } : null;
  }
  const name = normalizeCustomerName(q);
  return name.replace(/[^a-z]/g, "").length >= rules.minLetters ? { kind: "name", value: name } : null;
}

export async function searchCustomers(venueId: string, query: string, isOwner: boolean): Promise<CustomerSuggestion[]> {
  const term = searchTerm(query, isOwner);
  if (!term) return [];
  const limit = isOwner ? SEARCH_RULES.owner.limit : SEARCH_RULES.manager.limit;
  const like = `%${term.value.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
  const rows =
    term.kind === "phone"
      ? await prisma.$queryRaw<{ name: string; phone: string }[]>`
          SELECT name, phone FROM "Customer"
          WHERE "venueId" = ${venueId} AND generic = false AND phone LIKE ${like}
          ORDER BY "updatedAt" DESC LIMIT ${limit}`
      : await prisma.$queryRaw<{ name: string; phone: string }[]>`
          SELECT name, phone FROM "Customer"
          WHERE "venueId" = ${venueId} AND generic = false AND name <> ${DELETED_CUSTOMER_NAME}
            AND translate(lower(name), ${ACCENTED}, ${PLAIN}) LIKE ${like}
          ORDER BY "updatedAt" DESC LIMIT ${limit}`;
  return rows.map((r) => ({ name: r.name, phone: canonicalPhone(r.phone) }));
}
