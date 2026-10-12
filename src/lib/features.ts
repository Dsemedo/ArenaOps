/**
 * Liberação gradual de funcionalidades por arena, controlada por variável de ambiente.
 * Valor: lista de slugs separados por vírgula, ou "*" para todas. Ausente = desligada.
 * Só pode ser lido no servidor.
 */
const FEATURE_ENV = {
  publicBooking: "FEATURE_PUBLIC_BOOKING",
} as const;

export type Feature = keyof typeof FEATURE_ENV;

export function isFeatureEnabled(feature: Feature, venueSlug: string): boolean {
  const raw = process.env[FEATURE_ENV[feature]]?.trim();
  if (!raw) return false;
  if (raw === "*") return true;
  return raw
    .split(",")
    .map((s) => s.trim())
    .includes(venueSlug);
}
