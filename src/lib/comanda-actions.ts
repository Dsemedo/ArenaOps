"use server";

import { Prisma } from "@prisma/client";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { prisma } from "./db";
import { requireVenueAccess, type VenueRole } from "./auth";
import { isVenueModuleEnabled } from "./venue-modules";
import { parseBRLToCents } from "./money";
import {
  COMANDA_MAX_QUANTITY,
  COMANDA_PAYMENT_METHODS,
  SALE_CATEGORIES,
  SALE_ITEM_NAME_MAX,
} from "./comandas";
import { COMANDA_INCLUDE, toComandaDTO } from "./comanda-data";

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

export async function createSaleItemAction(slug: string, formData: FormData) {
  const g = await gate(slug, "owner");
  if (!g.ok) return g;
  const parsed = parseSaleItem(formData);
  if (!parsed.ok) return parsed;
  await prisma.saleItem.create({ data: { venueId: g.access.venueId, ...parsed.data } });
  revalidatePath(`/a/${slug}/admin`);
  return { ok: true as const };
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
        await tx.comandaItem.update({
          where: { id: sameLine.id },
          data: { quantity: Math.min(COMANDA_MAX_QUANTITY, sameLine.quantity + quantity) },
        });
      } else {
        await tx.comandaItem.create({
          data: { comandaId, saleItemId: item.id, name: item.name, unitPriceCents: item.priceCents, quantity },
        });
      }
    });
  } catch (err) {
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
  if (typeof quantity !== "number" || !Number.isInteger(quantity) || quantity < 0 || quantity > COMANDA_MAX_QUANTITY) {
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

/** Fecha com a forma de pagamento; depois disso a comanda não muda. */
export async function closeComandaAction(slug: string, comandaId: unknown, paymentMethod: unknown) {
  const g = await gate(slug, "manager");
  if (!g.ok) return g;
  const venueId = g.access.venueId;
  if (!validId(comandaId)) return { ok: false as const, error: "Comanda não encontrada" };
  if (!COMANDA_PAYMENT_METHODS.some((m) => m.value === paymentMethod)) {
    return { ok: false as const, error: "Escolha como foi pago" };
  }

  try {
    await prisma.$transaction(async (tx) => {
      await lockOpenComanda(tx, venueId, comandaId);
      const lines = await tx.comandaItem.count({ where: { comandaId } });
      if (lines === 0) throw new Error("EMPTY");
      await tx.comanda.update({
        where: { id: comandaId },
        data: { status: "closed", paymentMethod: paymentMethod as string, closedAt: new Date() },
      });
    });
  } catch (err) {
    if (err instanceof Error && err.message === "EMPTY") {
      return { ok: false as const, error: "Inclua pelo menos um item antes de fechar" };
    }
    return txFailure(err);
  }
  return comandaResult(slug, venueId, comandaId);
}

/** Só o dono reabre, para corrigir algum lançamento. */
export async function reopenComandaAction(slug: string, comandaId: unknown) {
  const g = await gate(slug, "owner");
  if (!g.ok) return g;
  const venueId = g.access.venueId;
  if (!validId(comandaId)) return { ok: false as const, error: "Comanda não encontrada" };
  const { count } = await prisma.comanda.updateMany({
    where: { id: comandaId, venueId, status: "closed" },
    data: { status: "open", paymentMethod: null, closedAt: null },
  });
  if (count === 0) return { ok: false as const, error: "Comanda não encontrada" };
  return comandaResult(slug, venueId, comandaId);
}
