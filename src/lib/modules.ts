/**
 * Catálogo de módulos liberáveis por arena (só o admin do sistema liga/desliga).
 * Agenda é núcleo e não entra aqui.
 */

export const VENUE_MODULES = [
  "mensalistas",
  "desempenho",
  "turmas",
  "eventos",
  "dayuse",
  "comandas",
  "clientes",
  "precos",
] as const;

export type VenueModuleId = (typeof VENUE_MODULES)[number];

export type VenueModuleDef = {
  id: VenueModuleId;
  label: string;
  description: string;
  /** Se não houver registro no banco, vale este padrão (arenas antigas não perdem nada). */
  defaultEnabled: boolean;
};

export const VENUE_MODULE_DEFS: VenueModuleDef[] = [
  {
    id: "mensalistas",
    label: "Mensalistas",
    description: "Aba para cadastrar e gerenciar horários semanais fixos.",
    defaultEnabled: true,
  },
  {
    id: "desempenho",
    label: "Desempenho",
    description: "Aba de faturamento, ocupação e indicadores (só o dono).",
    defaultEnabled: true,
  },
  {
    id: "turmas",
    label: "Turmas",
    description: "Aba de aulas (futevôlei, beach tênis, etc.) com alunos e horário reservado.",
    defaultEnabled: false,
  },
  {
    id: "eventos",
    label: "Eventos",
    description: "Aba para locações combinadas (aniversário, confraternização) em um ou mais espaços, com valor fechado.",
    defaultEnabled: false,
  },
  {
    id: "dayuse",
    label: "Day use",
    description:
      "Período recorrente em quadras de areia: a quadra sai da locação por hora e o balcão lança quem pagou a entrada.",
    defaultEnabled: false,
  },
  {
    id: "comandas",
    label: "Comandas",
    description: "Cadastro dos itens vendidos (bebidas, comidas) e comanda de consumo a partir de cada reserva.",
    defaultEnabled: false,
  },
  {
    id: "clientes",
    label: "Clientes",
    description: "Aba com a lista de clientes das reservas e o histórico de cada um (só o dono).",
    defaultEnabled: false,
  },
  {
    id: "precos",
    label: "Preços detalhados",
    description:
      "Tabela de preços por campo de futebol e por esporte de areia: semana, fim de semana/feriado, mensalista e faixas de horário. Substitui o preço por hora desses espaços.",
    defaultEnabled: false,
  },
];

export function isVenueModuleId(value: unknown): value is VenueModuleId {
  return typeof value === "string" && (VENUE_MODULES as readonly string[]).includes(value);
}

export function moduleEnabled(
  moduleId: VenueModuleId,
  overrides: ReadonlyMap<string, boolean> | Record<string, boolean>,
): boolean {
  const def = VENUE_MODULE_DEFS.find((m) => m.id === moduleId);
  if (!def) return false;
  if (overrides instanceof Map) {
    return overrides.has(moduleId) ? !!overrides.get(moduleId) : def.defaultEnabled;
  }
  if (Object.prototype.hasOwnProperty.call(overrides, moduleId)) {
    return !!(overrides as Record<string, boolean>)[moduleId];
  }
  return def.defaultEnabled;
}

export function modulesStatus(overrides: ReadonlyMap<string, boolean> | Record<string, boolean>) {
  return VENUE_MODULE_DEFS.map((m) => ({
    ...m,
    enabled: moduleEnabled(m.id, overrides),
  }));
}
