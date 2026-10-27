import { weekdayOf } from "./time";

/** Horário de um dia, em horas cheias (fecha até 24); null = não abre. */
export type DayHours = { open: number; close: number } | null;
/** Sete dias, índice = dia da semana (0 = domingo, como `getDay`). */
export type WeekHours = DayHours[];

/** Ordem na tela: segunda primeiro. */
export const WEEK_ORDER = [1, 2, 3, 4, 5, 6, 0] as const;
const SHORT = ["Dom", "Seg", "Ter", "Qua", "Qui", "Sex", "Sáb"];

function validDay(d: unknown): d is { open: number; close: number } {
  if (!d || typeof d !== "object") return false;
  const { open, close } = d as { open: unknown; close: unknown };
  return (
    Number.isInteger(open) &&
    Number.isInteger(close) &&
    (open as number) >= 0 &&
    (close as number) <= 24 &&
    (close as number) > (open as number)
  );
}

/**
 * Horário da semana gravado na arena. Sem horário por dia (arenas antigas),
 * todos os dias usam o horário geral.
 */
export function weekHoursOf(raw: unknown, openHour: number, closeHour: number): WeekHours {
  if (Array.isArray(raw) && raw.length === 7 && raw.every((d) => d === null || validDay(d))) {
    return raw.map((d) => (d ? { open: d.open, close: d.close } : null));
  }
  return Array.from({ length: 7 }, () => ({ open: openHour, close: closeHour }));
}

export function venueWeekHours(v: { weekHours: unknown; openHour: number; closeHour: number }): WeekHours {
  return weekHoursOf(v.weekHours, v.openHour, v.closeHour);
}

export function hoursOnDate(week: WeekHours, dateISO: string): DayHours {
  return week[weekdayOf(dateISO)] ?? null;
}

/** Abertura mais cedo e fechamento mais tarde da semana (para listas de horário). */
export function weekEnvelope(week: WeekHours): { openHour: number; closeHour: number } | null {
  const open = week.filter((d): d is { open: number; close: number } => d !== null);
  if (open.length === 0) return null;
  return { openHour: Math.min(...open.map((d) => d.open)), closeHour: Math.max(...open.map((d) => d.close)) };
}

/** O horário [início, fim) cabe no funcionamento do dia? */
export function fitsHours(day: DayHours, startMinute: number, endMinute: number): boolean {
  return !!day && startMinute >= day.open * 60 && endMinute <= day.close * 60;
}

const FULL = ["domingo", "segunda", "terça", "quarta", "quinta", "sexta", "sábado"];

/** Mensagem para horário fora do funcionamento do dia. */
export function outsideHoursMessage(day: DayHours, weekday?: number): string {
  const which =
    weekday === undefined ? "neste dia" : `${weekday === 0 || weekday === 6 ? "no" : "na"} ${FULL[weekday]}`;
  if (!day) return `A arena fica fechada ${which}`;
  return `Fora do horário de funcionamento ${which} (${hourText(day.open)}–${hourText(day.close)})`;
}

/** Turma repete em vários dias: o horário precisa caber em todos eles. */
export function classHoursError(
  week: WeekHours,
  weekdays: number[],
  startMinute: number,
  endMinute: number,
): string | null {
  for (const wd of [...weekdays].sort((a, b) => WEEK_ORDER.indexOf(a as 0) - WEEK_ORDER.indexOf(b as 0))) {
    const day = week[wd] ?? null;
    if (!fitsHours(day, startMinute, endMinute)) return outsideHoursMessage(day, wd);
  }
  return null;
}

export function hourText(h: number): string {
  return `${String(h).padStart(2, "0")}:00`;
}

/** "Seg a Sex 12:00–21:00 · Sáb 09:00–17:00 · Dom fechado" */
export function weekHoursSummary(week: WeekHours): string {
  const key = (d: DayHours) => (d ? `${d.open}-${d.close}` : "x");
  const groups: { days: number[]; hours: DayHours }[] = [];
  for (const wd of WEEK_ORDER) {
    const last = groups.at(-1);
    if (last && key(last.hours) === key(week[wd])) last.days.push(wd);
    else groups.push({ days: [wd], hours: week[wd] });
  }
  if (groups.length === 1) {
    const d = groups[0].hours;
    return d ? `Das ${hourText(d.open)} às ${hourText(d.close)}, todos os dias` : "Fechada todos os dias";
  }
  return groups
    .map((g) => {
      const first = SHORT[g.days[0]];
      const label = g.days.length === 1 ? first : `${first} a ${SHORT[g.days[g.days.length - 1]]}`;
      return g.hours ? `${label} ${hourText(g.hours.open)}–${hourText(g.hours.close)}` : `${label} fechado`;
    })
    .join(" · ");
}
