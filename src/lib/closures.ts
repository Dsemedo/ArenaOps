import { minuteToTime, rangesOverlap } from "./time";

/** Até quantos dias um fechamento pode durar. */
export const CLOSURE_MAX_DAYS = 62;
export const CLOSURE_REASON_MAX = 120;

export type ClosureRule = {
  startDate: string;
  endDate: string;
  /** null = dia inteiro */
  startMinute: number | null;
  endMinute: number | null;
  /** Vazio = todos os espaços */
  fieldIds: string[];
};

export type MinuteRange = { startMinute: number; endMinute: number };

export function closureRange(c: Pick<ClosureRule, "startMinute" | "endMinute">): MinuteRange {
  return c.startMinute === null || c.endMinute === null
    ? { startMinute: 0, endMinute: 24 * 60 }
    : { startMinute: c.startMinute, endMinute: c.endMinute };
}

export function closureAppliesTo(c: ClosureRule, fieldId: string, date: string): boolean {
  if (date < c.startDate || date > c.endDate) return false;
  return c.fieldIds.length === 0 || c.fieldIds.includes(fieldId);
}

/** Faixas fechadas do espaço no dia, já unidas (sem sobreposição) e em ordem. */
export function closedRangesFor(closures: ClosureRule[], fieldId: string, date: string): MinuteRange[] {
  const ranges = closures
    .filter((c) => closureAppliesTo(c, fieldId, date))
    .map(closureRange)
    .sort((a, b) => a.startMinute - b.startMinute);
  const merged: MinuteRange[] = [];
  for (const r of ranges) {
    const last = merged.at(-1);
    if (last && r.startMinute <= last.endMinute) last.endMinute = Math.max(last.endMinute, r.endMinute);
    else merged.push({ ...r });
  }
  return merged;
}

export function isClosed(
  closures: ClosureRule[],
  fieldId: string,
  date: string,
  startMinute: number,
  endMinute: number,
): boolean {
  return closedRangesFor(closures, fieldId, date).some((r) =>
    rangesOverlap(startMinute, endMinute, r.startMinute, r.endMinute),
  );
}

/** Minutos fechados do espaço dentro de [fromMinute, toMinute) no dia. */
export function closedMinutes(
  closures: ClosureRule[],
  fieldId: string,
  date: string,
  fromMinute: number,
  toMinute: number,
): number {
  let total = 0;
  for (const r of closedRangesFor(closures, fieldId, date)) {
    total += Math.max(0, Math.min(r.endMinute, toMinute) - Math.max(r.startMinute, fromMinute));
  }
  return total;
}

/** "Dia inteiro" ou "14:00–18:00". */
export function closureTimeLabel(c: Pick<ClosureRule, "startMinute" | "endMinute">): string {
  if (c.startMinute === null || c.endMinute === null) return "Dia inteiro";
  return `${minuteToTime(c.startMinute)}–${minuteToTime(c.endMinute)}`;
}
