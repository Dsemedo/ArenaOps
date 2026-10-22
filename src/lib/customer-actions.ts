"use server";

import { requireVenueAccess } from "./auth";
import { isVenueModuleEnabled } from "./venue-modules";
import { nowInArenaTimeZone } from "./time";
import { CUSTOMER_KEY_MAX } from "./customers";
import { getCustomerDetail, listCustomers } from "./customer-data";

/** A aba reúne dados pessoais dos clientes da arena: só o dono. */
async function gate(slug: string) {
  const access = await requireVenueAccess(slug, "owner");
  if (!(await isVenueModuleEnabled(access.venueId, "clientes"))) {
    return { ok: false as const, error: "Módulo Clientes não está liberado para esta arena" };
  }
  return { ok: true as const, access };
}

export async function listCustomersAction(slug: string) {
  const g = await gate(slug);
  if (!g.ok) return g;
  return { ok: true as const, customers: await listCustomers(g.access.venueId, nowInArenaTimeZone()) };
}

export async function getCustomerAction(slug: string, key: unknown) {
  const g = await gate(slug);
  if (!g.ok) return g;
  if (typeof key !== "string" || !key.includes("|") || key.length > CUSTOMER_KEY_MAX) {
    return { ok: false as const, error: "Cliente não encontrado" };
  }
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
