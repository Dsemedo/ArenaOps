/** Modalidades de aula na aba Turmas. */
export const CLASS_MODALITIES = [
  "futebol",
  "futevolei",
  "beach_tenis",
  "volei",
  "outro",
] as const;

export type ClassModality = (typeof CLASS_MODALITIES)[number];

export const CLASS_MODALITY_LABEL: Record<ClassModality, string> = {
  futebol: "Futebol",
  futevolei: "Futevôlei",
  beach_tenis: "Beach tênis",
  volei: "Vôlei",
  outro: "Outro",
};

export function normalizeClassModality(value: unknown): ClassModality | null {
  return typeof value === "string" && (CLASS_MODALITIES as readonly string[]).includes(value)
    ? (value as ClassModality)
    : null;
}
