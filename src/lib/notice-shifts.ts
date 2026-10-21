import { formatNotice } from "./time";

/** Valor especial: o horário só pode ser reservado até o fim do dia anterior. */
export const NOTICE_PREVIOUS_DAY = -1;

export const PUBLIC_MIN_NOTICE_OPTIONS = [
  30,
  60,
  120,
  180,
  300,
  720,
  NOTICE_PREVIOUS_DAY,
  1440,
  2880,
] as const;
export const DEFAULT_PUBLIC_MIN_NOTICE_MINUTES = 30;

export function isMinNoticeOption(value: number): boolean {
  return (PUBLIC_MIN_NOTICE_OPTIONS as readonly number[]).includes(value);
}

export function normalizeMinNotice(value: number): number {
  return isMinNoticeOption(value) ? value : DEFAULT_PUBLIC_MIN_NOTICE_MINUTES;
}

/** "3 horas" ou "até o dia anterior". */
export function noticeLabel(value: number): string {
  return value === NOTICE_PREVIOUS_DAY ? "até o dia anterior" : formatNotice(value);
}

/** Turnos da antecedência mínima; o turno é o do horário de início da reserva. */
export const NOTICE_SHIFTS = [
  { id: "morning", label: "Manhã", range: "até 12h" },
  { id: "afternoon", label: "Tarde", range: "12h às 18h" },
  { id: "evening", label: "Noite", range: "a partir das 18h" },
] as const;

export type NoticeShift = (typeof NOTICE_SHIFTS)[number]["id"];
export type ShiftNotice = Record<NoticeShift, number>;

export function shiftOfMinute(startMinute: number): NoticeShift {
  if (startMinute >= 18 * 60) return "evening";
  if (startMinute >= 12 * 60) return "afternoon";
  return "morning";
}

export function venueShiftNotice(venue: {
  publicMinNoticeMorningMinutes: number;
  publicMinNoticeAfternoonMinutes: number;
  publicMinNoticeEveningMinutes: number;
}): ShiftNotice {
  return {
    morning: normalizeMinNotice(venue.publicMinNoticeMorningMinutes),
    afternoon: normalizeMinNotice(venue.publicMinNoticeAfternoonMinutes),
    evening: normalizeMinNotice(venue.publicMinNoticeEveningMinutes),
  };
}

export function noticeForStart(notice: ShiftNotice, startMinute: number): number {
  return normalizeMinNotice(notice[shiftOfMinute(startMinute)]);
}

/** "3 horas" quando os três turnos são iguais; senão "manhã até o dia anterior · tarde 1 hora · noite 1 hora". */
export function shiftNoticeSummary(notice: ShiftNotice): string {
  const values = NOTICE_SHIFTS.map((s) => notice[s.id]);
  if (values.every((v) => v === values[0])) return noticeLabel(values[0]);
  return NOTICE_SHIFTS.map((s) => `${s.label.toLowerCase()} ${noticeLabel(notice[s.id])}`).join(" · ");
}
