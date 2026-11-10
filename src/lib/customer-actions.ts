"use server";

import { revalidatePath } from "next/cache";
import { requireVenueAccess } from "./auth";
import { isVenueModuleEnabled } from "./venue-modules";
import { nowInArenaTimeZone } from "./time";
import { CUSTOMER_KEY_MAX } from "./customers";
import { getCustomerDetail, listCustomers } from "./customer-data";
import { deleteCustomer, updateCustomer } from "./customer-edit";
import { searchCustomers } from "./customer-search";

/** A aba reúne dados pessoais dos clientes da arena: só o dono. */
async function gate(slug: string) {
  const access = await requireVenueAccess(slug, "owner");
  if (!(await isVenueModuleEnabled(access.venueId, "clientes"))) {
    return { ok: false as const, error: "Módulo Clientes não está liberado para esta arena" };
  }
  return { ok: true as const, access };
}

function validKey(key: unknown): key is string {
  return typeof key === "string" && key.includes("|") && key.length <= CUSTOMER_KEY_MAX;
}

export async function listCustomersAction(slug: string) {
  const g = await gate(slug);
  if (!g.ok) return g;
  return { ok: true as const, customers: await listCustomers(g.access.venueId, nowInArenaTimeZone()) };
}

export async function getCustomerAction(slug: string, key: unknown) {
  const g = await gate(slug);
  if (!g.ok) return g;
  if (!validKey(key)) return { ok: false as const, error: "Cliente não encontrado" };
  const venueId = g.access.venueId;
  const customer = await getCustomerDetail(
    venueId,
    key,
    nowInArenaTimeZone(),
    await isVenueModuleEnabled(venueId, "comandas"),
  );
  if (!customer) return { ok: false as const, error: "Cliente não encontrado" };
  return { ok: true as const, customer };
}

export async function updateCustomerAction(slug: string, key: unknown, name: unknown, phone: unknown) {
  const g = await gate(slug);
  if (!g.ok) return g;
  if (!validKey(key) || typeof name !== "string" || typeof phone !== "string" || phone.length > 40) {
    return { ok: false as const, error: "Dados inválidos" };
  }
  const result = await updateCustomer(g.access.venueId, key, name, phone);
  if (result.ok) revalidatePath(`/a/${slug}/admin`);
  return result;
}

/** Sugestão de cliente ao digitar nome ou telefone num formulário do painel. */
export async function searchCustomersAction(slug: string, query: unknown) {
  const access = await requireVenueAccess(slug, "manager");
  if (typeof query !== "string" || query.length > 60) return { ok: true as const, customers: [] };
  const customers = await searchCustomers(access.venueId, query, access.role === "owner");
  return { ok: true as const, customers };
}

export async function deleteCustomerAction(slug: string, key: unknown, confirmation: unknown) {
  const g = await gate(slug);
  if (!g.ok) return g;
  if (!validKey(key) || typeof confirmation !== "string" || confirmation.length > 40) {
    return { ok: false as const, error: "Dados inválidos" };
  }
  const result = await deleteCustomer(g.access.venueId, key, confirmation, nowInArenaTimeZone());
  if (result.ok) revalidatePath(`/a/${slug}/admin`);
  return result;
}
