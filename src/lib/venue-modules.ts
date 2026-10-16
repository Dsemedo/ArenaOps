import { prisma } from "./db";
import {
  moduleEnabled,
  modulesStatus,
  type VenueModuleId,
  VENUE_MODULES,
} from "./modules";

export async function loadVenueModuleOverrides(venueId: string) {
  const rows = await prisma.venueModule.findMany({
    where: { venueId },
    select: { moduleId: true, enabled: true },
  });
  return new Map(rows.map((r) => [r.moduleId, r.enabled]));
}

export async function getVenueModulesStatus(venueId: string) {
  return modulesStatus(await loadVenueModuleOverrides(venueId));
}

export async function isVenueModuleEnabled(venueId: string, moduleId: VenueModuleId) {
  const overrides = await loadVenueModuleOverrides(venueId);
  return moduleEnabled(moduleId, overrides);
}

/** Mapa moduleId → enabled, com defaults preenchidos. */
export async function getVenueModulesMap(venueId: string): Promise<Record<VenueModuleId, boolean>> {
  const overrides = await loadVenueModuleOverrides(venueId);
  const out = {} as Record<VenueModuleId, boolean>;
  for (const id of VENUE_MODULES) {
    out[id] = moduleEnabled(id, overrides);
  }
  return out;
}
