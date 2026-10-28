/** Durações da reserva pelo link para quadras e campos (máximo de 2h). */
export const PUBLIC_DURATION_OPTIONS = [60, 90, 120] as const;
export const PUBLIC_MIN_DURATION_MINUTES = PUBLIC_DURATION_OPTIONS[0];
export const PUBLIC_MAX_DURATION_MINUTES = PUBLIC_DURATION_OPTIONS[PUBLIC_DURATION_OPTIONS.length - 1];

export const PUBLIC_START_STEP_OPTIONS = [30, 60] as const;
export type PublicStartStep = (typeof PUBLIC_START_STEP_OPTIONS)[number];

/** Como a arena aceita horário quebrado no link: início em hora e meia e duração de 1h30. */
export type PublicSlotRules = { startStepMinutes: PublicStartStep; halfHourDurations: boolean };

export const DEFAULT_SLOT_RULES: PublicSlotRules = { startStepMinutes: 30, halfHourDurations: true };

export function isPublicStartStep(value: number): value is PublicStartStep {
  return (PUBLIC_START_STEP_OPTIONS as readonly number[]).includes(value);
}

export function publicSlotRules(v: {
  publicStartStepMinutes: number;
  publicHalfHourDurations: boolean;
}): PublicSlotRules {
  return {
    startStepMinutes: isPublicStartStep(v.publicStartStepMinutes) ? v.publicStartStepMinutes : 30,
    halfHourDurations: v.publicHalfHourDurations,
  };
}

export function publicDurationOptions(rules: PublicSlotRules): number[] {
  return PUBLIC_DURATION_OPTIONS.filter((d) => rules.halfHourDurations || d % 60 === 0);
}

/** Resumo curto para a linha "Regras" das configurações. */
export function publicSlotRulesSummary(rules: PublicSlotRules): string {
  const halfHourStart = rules.startStepMinutes === 30;
  if (halfHourStart && rules.halfHourDurations) return "aceita horário quebrado";
  if (!halfHourStart && !rules.halfHourDurations) return "só hora cheia";
  return halfHourStart ? "sem 1h30" : "início só em hora cheia";
}
