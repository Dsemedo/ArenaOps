export const FIELD_CATEGORIES = ["futebol", "areia", "evento"] as const;

export type FieldCategory = (typeof FIELD_CATEGORIES)[number];

export const DEFAULT_FIELD_CATEGORY: FieldCategory = "futebol";

export const FIELD_CATEGORY_LABEL: Record<FieldCategory, string> = {
  futebol: "Campo de futebol",
  areia: "Quadra de areia",
  evento: "Evento / entretenimento",
};

export function normalizeFieldCategory(value: unknown): FieldCategory | null {
  return typeof value === "string" && (FIELD_CATEGORIES as readonly string[]).includes(value)
    ? (value as FieldCategory)
    : null;
}

/** Valor salvo no banco que não seja reconhecido vira o padrão. */
export function fieldCategoryOf(value: string | null | undefined): FieldCategory {
  return normalizeFieldCategory(value) ?? DEFAULT_FIELD_CATEGORY;
}

/** Espaço de evento (churrasqueira, salão): o cliente escolhe quantas horas quiser. */
export function hasFlexibleDuration(category: FieldCategory): boolean {
  return category === "evento";
}
