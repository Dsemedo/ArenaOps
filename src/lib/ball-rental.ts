import type { FieldCategory } from "./field-category";

export const BALL_RENTAL_MAX_CENTS = 100_000;

/** Modalidade obrigatória ao marcar uma quadra de areia. */
export const SAND_SPORTS = ["volei", "beach_tenis", "futevolei"] as const;

export type SandSport = (typeof SAND_SPORTS)[number];

export const SAND_SPORT_LABEL: Record<SandSport, string> = {
  volei: "Vôlei",
  beach_tenis: "Beach tênis",
  futevolei: "Futevôlei",
};

export type BallKind = "futebol" | "volei" | "futevolei";

export const BALL_LABEL: Record<BallKind, string> = {
  futebol: "Bola de futebol",
  volei: "Bola de vôlei",
  futevolei: "Bola de futevôlei",
};

export type VenueBallSettings = {
  ballFutebolCents: number | null;
  ballVoleiCents: number | null;
  ballFutevoleiCents: number | null;
};

/** Preços como o painel recebe, sem o prefixo da coluna. */
export type BallPrices = {
  futebolCents: number | null;
  voleiCents: number | null;
  futevoleiCents: number | null;
};

export function toVenueBallSettings(balls: BallPrices): VenueBallSettings {
  return {
    ballFutebolCents: balls.futebolCents,
    ballVoleiCents: balls.voleiCents,
    ballFutevoleiCents: balls.futevoleiCents,
  };
}

export type BallOffer = { cents: number; label: string };

function validCents(value: number | null): value is number {
  return value !== null && Number.isInteger(value) && value > 0 && value <= BALL_RENTAL_MAX_CENTS;
}

export function normalizeSandSport(value: unknown): SandSport | null {
  return typeof value === "string" && (SAND_SPORTS as readonly string[]).includes(value)
    ? (value as SandSport)
    : null;
}

export function sandSportLabel(value: string | null | undefined): string | null {
  const sport = normalizeSandSport(value);
  return sport ? SAND_SPORT_LABEL[sport] : null;
}

/** Qual bola essa combinação de campo e modalidade pode alugar. Beach tênis não aluga. */
export function ballKindFor(category: FieldCategory, sport: SandSport | null): BallKind | null {
  if (category === "futebol") return "futebol";
  if (category !== "areia") return null;
  if (sport === "volei" || sport === "futevolei") return sport;
  return null;
}

export function ballCentsOf(venue: VenueBallSettings, kind: BallKind): number | null {
  if (kind === "futebol") return venue.ballFutebolCents;
  if (kind === "volei") return venue.ballVoleiCents;
  return venue.ballFutevoleiCents;
}

/** Bola que a arena aluga nessa situação; null = não oferece. */
export function ballOfferFor(
  venue: VenueBallSettings,
  category: FieldCategory,
  sport: SandSport | null,
): BallOffer | null {
  const kind = ballKindFor(category, sport);
  if (!kind) return null;
  const cents = ballCentsOf(venue, kind);
  return validCents(cents) ? { cents, label: BALL_LABEL[kind] } : null;
}

/**
 * Modalidade e bola a partir do formulário. O valor da bola vem da arena, nunca do cliente.
 * Campo de futebol ignora modalidade. Quadra de areia exige uma. Espaço de evento não tem nenhum dos dois.
 */
export function resolveCourtExtras(
  venue: VenueBallSettings,
  category: FieldCategory,
  rawSport: unknown,
  wantsBall: boolean,
):
  | { ok: true; sandSport: SandSport | null; ballRentalCents: number | null }
  | { ok: false; error: string } {
  if (category === "evento") return { ok: true, sandSport: null, ballRentalCents: null };
  if (category === "futebol") {
    const ball = ballOfferFor(venue, "futebol", null);
    if (wantsBall && !ball) {
      return { ok: false, error: "A arena não está alugando bola de futebol. Desmarque a opção." };
    }
    return { ok: true, sandSport: null, ballRentalCents: wantsBall && ball ? ball.cents : null };
  }

  const sandSport = normalizeSandSport(rawSport);
  if (!sandSport) {
    return { ok: false, error: "Escolha a modalidade: vôlei, beach tênis ou futevôlei." };
  }
  const ball = ballOfferFor(venue, "areia", sandSport);
  if (wantsBall && !ball) {
    return {
      ok: false,
      error:
        sandSport === "beach_tenis"
          ? "Beach tênis não tem aluguel de bola. Desmarque a opção."
          : "A arena não está alugando essa bola. Desmarque a opção.",
    };
  }
  return { ok: true, sandSport, ballRentalCents: wantsBall && ball ? ball.cents : null };
}
