"use server";

import { Prisma } from "@prisma/client";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { prisma } from "./db";
import { requireVenueAccess, type VenueRole } from "./auth";
import { isVenueModuleEnabled } from "./venue-modules";
import { parseBRLToCents } from "./money";
import {
  COMANDA_LINE_MAX_QUANTITY,
  COMANDA_MAX_QUANTITY,
  COMANDA_NAME_MAX,
  COMANDA_PAYMENT_METHODS,
  SALE_CATEGORIES,
  SALE_ITEM_NAME_MAX,
  STOCK_ENTRY_MAX,
  STOCK_MAX,
} from "./comandas";
import { COMANDA_INCLUDE, toComandaDTO } from "./comanda-data";
import { LONG_TX } from "./bookings";
import { linkCustomer } from "./customer-link";
import { canonicalPhone } from "./phone";

type Fail = { ok: false; error: string };

async function gate(slug: string, minimum: VenueRole) {
  const access = await requireVenueAccess(slug, minimum);
  if (!(await isVenueModuleEnabled(access.venueId, "comandas"))) {
    return { ok: false as const, error: "Módulo Comandas não está liberado para esta arena" };
  }
  return { ok: true as const, access };
}

function validId(value: unknown): value is string {
  return typeof value === "string" && value.length > 0 && value.length <= 40;
}

async function fieldNames(venueId: string) {
  const fields = await prisma.field.findMany({
    where: { venueId },
    orderBy: { sortOrder: "asc" },
    select: { id: true, name: true },
  });
  return new Map(fields.map((f) => [f.id, f.name]));
}

async function comandaResult(slug: string, venueId: string, comandaId: string) {
  const row = await prisma.comanda.findFirst({ where: { id: comandaId, venueId }, include: COMANDA_INCLUDE });
  if (!row) return { ok: false as const, error: "Comanda não encontrada" };
  revalidatePath(`/a/${slug}/admin`);
  return { ok: true as const, comanda: toComandaDTO(row, await fieldNames(venueId)) };
}

/** Trava a comanda da arena e confirma que está aberta antes de mexer nela. */
async function lockOpenComanda(tx: Prisma.TransactionClient, venueId: string, comandaId: string) {
  const rows = await tx.$queryRaw<{ status: string }[]>`
    SELECT status FROM "Comanda" WHERE id = ${comandaId} AND "venueId" = ${venueId} FOR UPDATE`;
  if (rows.length === 0) throw new Error("NOT_FOUND");
  if (rows[0].status !== "open") throw new Error("CLOSED");
}

function txFailure(err: unknown): Fail {
  const msg = err instanceof Error ? err.message : "";
  if (msg === "NOT_FOUND") return { ok: false, error: "Comanda não encontrada" };
  if (msg === "CLOSED") return { ok: false, error: "Esta comanda já foi fechada" };
  console.error("Comanda falhou:", err);
  return { ok: false, error: "Não foi possível salvar a comanda. Tente novamente." };
}

/* ───────── Itens à venda (só o dono) ───────── */

const saleItemSchema = z.object({
  name: z.string().trim().min(1, "Informe o nome do item").max(SALE_ITEM_NAME_MAX, "Nome muito longo"),
  category: z.enum(SALE_CATEGORIES),
});

function parseSaleItem(formData: FormData) {
  const parsed = saleItemSchema.safeParse({
    name: formData.get("name"),
    category: formData.get("category") || "outro",
  });
  if (!parsed.success) return { ok: false as const, error: parsed.error.errors[0]?.message || "Dados inválidos" };
  const rawPrice = formData.get("price");
  const priceCents = parseBRLToCents(typeof rawPrice === "string" ? rawPrice : "");
  if (priceCents === undefined || priceCents === null) {
    return { ok: false as const, error: "Informe o preço — por exemplo, 8 ou 12,50" };
  }
  return { ok: true as const, data: { ...parsed.data, priceCents } };
}

/** Inteiro dentro do limite; texto vazio = não informado. */
function parseWholeNumber(raw: unknown, min: number, max: number): number | null | "invalid" {
  if (raw === null || raw === undefined) return null;
  const text = String(raw).trim();
  if (text === "") return null;
  if (!/^-?\d+$/.test(text)) return "invalid";
  const n = Number(text);
  return Number.isSafeInteger(n) && n >= min && n <= max ? n : "invalid";
}

export async function createSaleItemAction(slug: string, formData: FormData) {
  const g = await gate(slug, "owner");
  if (!g.ok) return g;
  const parsed = parseSaleItem(formData);
  if (!parsed.ok) return parsed;
  const stock = parseWholeNumber(formData.get("stock"), 0, STOCK_MAX);
  if (stock === "invalid") return { ok: false as const, error: "Estoque inválido — use um número inteiro" };
  await prisma.saleItem.create({ data: { venueId: g.access.venueId, ...parsed.data, stock } });
  revalidatePath(`/a/${slug}/admin`);
  return { ok: true as const };
}

/**
 * Estoque (dono e gerente): `entry` soma uma entrada, `set` corrige o número, `off` para de controlar.
 * Feito no banco numa instrução só, para não perder baixa de comanda fechada ao mesmo tempo.
 */
export async function adjustStockAction(slug: string, itemId: unknown, mode: unknown, value?: unknown) {
  const g = await gate(slug, "manager");
  if (!g.ok) return g;
  const venueId = g.access.venueId;
  if (!validId(itemId)) return { ok: false as const, error: "Item não encontrado" };

  let rows: { stock: number | null }[];
  if (mode === "entry") {
    const n = parseWholeNumber(value, 1, STOCK_ENTRY_MAX);
    if (n === null || n === "invalid") return { ok: false as const, error: `Informe quantas unidades entraram (1 a ${STOCK_ENTRY_MAX})` };
    rows = await prisma.$queryRaw`
      UPDATE "SaleItem" SET stock = LEAST(COALESCE(stock, 0) + ${n}::int, ${STOCK_MAX}::int), "updatedAt" = now()
      WHERE id = ${itemId} AND "venueId" = ${venueId} RETURNING stock`;
  } else if (mode === "set") {
    const n = parseWholeNumber(value, -STOCK_MAX, STOCK_MAX);
    if (n === null || n === "invalid") return { ok: false as const, error: "Informe o estoque atual, em número inteiro" };
    rows = await prisma.$queryRaw`
      UPDATE "SaleItem" SET stock = ${n}::int, "updatedAt" = now()
      WHERE id = ${itemId} AND "venueId" = ${venueId} RETURNING stock`;
  } else if (mode === "off") {
    rows = await prisma.$queryRaw`
      UPDATE "SaleItem" SET stock = NULL, "updatedAt" = now()
      WHERE id = ${itemId} AND "venueId" = ${venueId} RETURNING stock`;
  } else {
    return { ok: false as const, error: "Pedido inválido" };
  }
  if (rows.length === 0) return { ok: false as const, error: "Item não encontrado" };
  revalidatePath(`/a/${slug}/admin`);
  return { ok: true as const, stock: rows[0].stock };
}

export async function updateSaleItemAction(slug: string, itemId: unknown, formData: FormData) {
  const g = await gate(slug, "owner");
  if (!g.ok) return g;
  if (!validId(itemId)) return { ok: false as const, error: "Item não encontrado" };
  const parsed = parseSaleItem(formData);
  if (!parsed.ok) return parsed;
  const { count } = await prisma.saleItem.updateMany({
    where: { id: itemId, venueId: g.access.venueId },
    data: { ...parsed.data, active: formData.get("active") === "on" },
  });
  if (count === 0) return { ok: false as const, error: "Item não encontrado" };
  revalidatePath(`/a/${slug}/admin`);
  return { ok: true as const };
}

/* ───────── Comandas (dono e gerente) ───────── */

/** Abre (ou devolve) a comanda da reserva; reserva de evento usa a comanda do evento inteiro. */
export async function openComandaAction(slug: string, bookingId: unknown) {
  const g = await gate(slug, "manager");
  if (!g.ok) return g;
  if (!validId(bookingId)) return { ok: false as const, error: "Reserva não encontrada" };
  const venueId = g.access.venueId;

  const booking = await prisma.booking.findFirst({
    where: { id: bookingId, field: { venueId } },
    select: { id: true, status: true, eventId: true },
  });
  if (!booking) return { ok: false as const, error: "Reserva não encontrada" };

  const key = booking.eventId ? { eventId: booking.eventId } : { bookingId: booking.id };
  const existing = await prisma.comanda.findFirst({ where: { venueId, ...key }, select: { id: true } });
  if (existing) return comandaResult(slug, venueId, existing.id);
  if (booking.status !== "confirmed") {
    return { ok: false as const, error: "Esta reserva foi cancelada" };
  }

  try {
    const created = await prisma.comanda.create({ data: { venueId, ...key }, select: { id: true } });
    return comandaResult(slug, venueId, created.id);
  } catch (err) {
    // Dois aparelhos abrindo ao mesmo tempo: a regra de uma por reserva já garante uma só.
    if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002") {
      const again = await prisma.comanda.findFirst({ where: { venueId, ...key }, select: { id: true } });
      if (again) return comandaResult(slug, venueId, again.id);
    }
    console.error("Abrir comanda falhou:", err);
    return { ok: false as const, error: "Não foi possível abrir a comanda. Tente novamente." };
  }
}

const avulsaSchema = z.object({
  name: z.string().trim().min(1, "Informe um nome para a comanda").max(COMANDA_NAME_MAX, "Nome muito longo"),
  phone: z
    .string()
    .trim()
    .max(30, "Telefone inválido")
    .refine((v) => v === "" || v.replace(/\D/g, "").length >= 8, "Telefone inválido")
    .transform(canonicalPhone),
});

/** Comanda sem reserva (balcão, mesa); telefone opcional liga o consumo ao perfil do cliente. */
export async function openAvulsaComandaAction(slug: string, formData: FormData) {
  const g = await gate(slug, "manager");
  if (!g.ok) return g;
  const parsed = avulsaSchema.safeParse({
    name: formData.get("name") ?? "",
    phone: formData.get("phone") ?? "",
  });
  if (!parsed.success) return { ok: false as const, error: parsed.error.errors[0]?.message || "Dados inválidos" };
  const venueId = g.access.venueId;
  const created = await prisma.comanda.create({
    data: {
      venueId,
      customerName: parsed.data.name.replace(/\s+/g, " "),
      customerPhone: parsed.data.phone || null,
      customerId: await linkCustomer(prisma, venueId, parsed.data.phone, parsed.data.name, { detectGeneric: true }),
    },
    select: { id: true },
  });
  return comandaResult(slug, venueId, created.id);
}

/** Lança um item; preço e nome vêm do cadastro, nunca do navegador. */
export async function addComandaItemAction(slug: string, comandaId: unknown, saleItemId: unknown, quantity: unknown) {
  const g = await gate(slug, "manager");
  if (!g.ok) return g;
  const venueId = g.access.venueId;
  if (!validId(comandaId) || !validId(saleItemId)) return { ok: false as const, error: "Pedido inválido" };
  if (typeof quantity !== "number" || !Number.isInteger(quantity) || quantity < 1 || quantity > COMANDA_MAX_QUANTITY) {
    return { ok: false as const, error: "Quantidade inválida" };
  }

  const item = await prisma.saleItem.findFirst({ where: { id: saleItemId, venueId, active: true } });
  if (!item) return { ok: false as const, error: "Item não encontrado" };

  try {
    await prisma.$transaction(async (tx) => {
      await lockOpenComanda(tx, venueId, comandaId);
      const sameLine = await tx.comandaItem.findFirst({
        where: { comandaId, saleItemId: item.id, unitPriceCents: item.priceCents },
      });
      if (sameLine) {
        if (sameLine.quantity + quantity > COMANDA_LINE_MAX_QUANTITY) {
          throw new Error("MAX_QTY");
        }
        await tx.comandaItem.update({
          where: { id: sameLine.id },
          data: { quantity: sameLine.quantity + quantity },
        });
      } else {
        await tx.comandaItem.create({
          data: { comandaId, saleItemId: item.id, name: item.name, unitPriceCents: item.priceCents, quantity },
        });
      }
    });
  } catch (err) {
    if (err instanceof Error && err.message === "MAX_QTY") {
      return { ok: false as const, error: `Limite de ${COMANDA_LINE_MAX_QUANTITY} unidades por item na comanda.` };
    }
    return txFailure(err);
  }
  return comandaResult(slug, venueId, comandaId);
}

/** Muda a quantidade de uma linha; zero tira o item da comanda. */
export async function setComandaLineQuantityAction(slug: string, lineId: unknown, quantity: unknown) {
  const g = await gate(slug, "manager");
  if (!g.ok) return g;
  const venueId = g.access.venueId;
  if (!validId(lineId)) return { ok: false as const, error: "Pedido inválido" };
  if (
    typeof quantity !== "number" ||
    !Number.isInteger(quantity) ||
    quantity < 0 ||
    quantity > COMANDA_LINE_MAX_QUANTITY
  ) {
    return { ok: false as const, error: "Quantidade inválida" };
  }

  const line = await prisma.comandaItem.findFirst({
    where: { id: lineId, comanda: { venueId } },
    select: { id: true, comandaId: true },
  });
  if (!line) return { ok: false as const, error: "Item não encontrado" };

  try {
    await prisma.$transaction(async (tx) => {
      await lockOpenComanda(tx, venueId, line.comandaId);
      if (quantity === 0) await tx.comandaItem.delete({ where: { id: line.id } });
      else await tx.comandaItem.update({ where: { id: line.id }, data: { quantity } });
    });
  } catch (err) {
    return txFailure(err);
  }
  return comandaResult(slug, venueId, line.comandaId);
}

/** Exclui uma comanda aberta que esteja sem nenhum item (aberta por engano ou desistência). */
export async function cancelEmptyComandaAction(slug: string, comandaId: unknown) {
  const g = await gate(slug, "manager");
  if (!g.ok) return g;
  const venueId = g.access.venueId;
  if (!validId(comandaId)) return { ok: false as const, error: "Comanda não encontrada" };

  try {
    await prisma.$transaction(async (tx) => {
      await lockOpenComanda(tx, venueId, comandaId);
      const count = await tx.comandaItem.count({ where: { comandaId } });
      if (count > 0) throw new Error("NOT_EMPTY");
      await tx.comanda.delete({ where: { id: comandaId } });
    });
  } catch (err) {
    if (err instanceof Error && err.message === "NOT_EMPTY") {
      return { ok: false as const, error: "Remova os itens da comanda antes de cancelar." };
    }
    return txFailure(err);
  }
  revalidatePath(`/a/${slug}/admin`);
  return { ok: true as const };
}

/** Fecha com a forma de pagamento; depois disso a comanda não muda. */
export async function closeComandaAction(slug: string, comandaId: unknown, paymentMethod: unknown) {
  const g = await gate(slug, "manager");
  if (!g.ok) return g;
  const venueId = g.access.venueId;
  if (!validId(comandaId)) return { ok: false as const, error: "Comanda não encontrada" };
  if (!COMANDA_PAYMENT_METHODS.some((m) => m.value === paymentMethod)) {
    return { ok: false as const, error: "Escolha como foi pago" };
  }

  let negative: { name: string; stock: number }[];
  try {
    negative = await prisma.$transaction(async (tx) => {
      await lockOpenComanda(tx, venueId, comandaId);
      const lines = await tx.comandaItem.findMany({
        where: { comandaId },
        select: { saleItemId: true, quantity: true },
      });
      if (lines.length === 0) throw new Error("EMPTY");

      // Baixa só de item que controla estoque; pode ficar negativo (o balcão não trava).
      const below: { name: string; stock: number }[] = [];
      const deducted: string[] = [];
      for (const [itemId, qty] of quantitiesByItem(lines)) {
        const rows = await tx.$queryRaw<{ name: string; stock: number }[]>`
          UPDATE "SaleItem" SET stock = stock - ${qty}::int, "updatedAt" = now()
          WHERE id = ${itemId} AND "venueId" = ${venueId} AND stock IS NOT NULL
          RETURNING name, stock`;
        if (rows.length === 0) continue;
        deducted.push(itemId);
        if (rows[0].stock < 0) below.push(rows[0]);
      }
      if (deducted.length > 0) {
        await tx.comandaItem.updateMany({
          where: { comandaId, saleItemId: { in: deducted } },
          data: { stockDeducted: true },
        });
      }
      await tx.comanda.update({
        where: { id: comandaId },
        data: { status: "closed", paymentMethod: paymentMethod as string, closedAt: new Date() },
      });
      return below;
    }, LONG_TX);
  } catch (err) {
    if (err instanceof Error && err.message === "EMPTY") {
      return { ok: false as const, error: "Inclua pelo menos um item antes de fechar" };
    }
    return txFailure(err);
  }
  const result = await comandaResult(slug, venueId, comandaId);
  return result.ok ? { ...result, negativeStock: negative } : result;
}

/** Soma por item, em ordem de id: itens sempre travados na mesma ordem evitam impasse entre fechamentos. */
function quantitiesByItem(lines: { saleItemId: string | null; quantity: number }[]): [string, number][] {
  const byItem = new Map<string, number>();
  for (const l of lines) {
    if (l.saleItemId) byItem.set(l.saleItemId, (byItem.get(l.saleItemId) ?? 0) + l.quantity);
  }
  return [...byItem.entries()].sort(([a], [b]) => a.localeCompare(b));
}

/** Só o dono reabre, para corrigir algum lançamento; o que saiu do estoque volta. */
export async function reopenComandaAction(slug: string, comandaId: unknown) {
  const g = await gate(slug, "owner");
  if (!g.ok) return g;
  const venueId = g.access.venueId;
  if (!validId(comandaId)) return { ok: false as const, error: "Comanda não encontrada" };
  try {
    await prisma.$transaction(async (tx) => {
      const rows = await tx.$queryRaw<{ status: string }[]>`
        SELECT status FROM "Comanda" WHERE id = ${comandaId} AND "venueId" = ${venueId} FOR UPDATE`;
      if (rows.length === 0 || rows[0].status !== "closed") throw new Error("NOT_FOUND");
      const lines = await tx.comandaItem.findMany({
        where: { comandaId, stockDeducted: true },
        select: { saleItemId: true, quantity: true },
      });
      for (const [itemId, qty] of quantitiesByItem(lines)) {
        await tx.$executeRaw`
          UPDATE "SaleItem" SET stock = stock + ${qty}::int, "updatedAt" = now()
          WHERE id = ${itemId} AND "venueId" = ${venueId} AND stock IS NOT NULL`;
      }
      await tx.comandaItem.updateMany({ where: { comandaId, stockDeducted: true }, data: { stockDeducted: false } });
      await tx.comanda.update({
        where: { id: comandaId },
        data: { status: "open", paymentMethod: null, closedAt: null },
      });
    }, LONG_TX);
  } catch (err) {
    return txFailure(err);
  }
  return comandaResult(slug, venueId, comandaId);
}
