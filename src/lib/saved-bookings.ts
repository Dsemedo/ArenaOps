import type { PublicBookingResult } from "./public-actions";

type Ok = Extract<PublicBookingResult, { ok: true }>;

export type SavedBooking = Ok["booking"] & {
  pix: Ok["pix"];
  /** Reserva criada no modo Mercado Pago (aguardando ou já paga). */
  awaitsMp?: boolean;
  savedAt: number;
  /** Ausente nas reservas salvas antes de existir a consulta de status. */
  token?: string;
};

const MAX_SAVED = 10;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const TOKEN_RE = /^[A-Za-z0-9_-]{43}$/;

function storageKey(slug: string) {
  return `arenaops:reservas:${slug}`;
}

function isString(value: unknown, max: number): value is string {
  return typeof value === "string" && value.length <= max;
}

function isMinute(value: unknown): value is number {
  return Number.isInteger(value) && (value as number) >= 0 && (value as number) <= 24 * 60;
}

function parsePix(value: unknown): SavedBooking["pix"] | undefined {
  if (value === null) return null;
  if (!value || typeof value !== "object") return undefined;
  const p = value as Record<string, unknown>;
  if (!isString(p.keyType, 20) || !isString(p.key, 100) || !isString(p.receiverName, 100) || !isString(p.code, 512)) {
    return undefined;
  }
  return { keyType: p.keyType, key: p.key, receiverName: p.receiverName, code: p.code };
}

function parseBooking(value: unknown): SavedBooking | null {
  if (!value || typeof value !== "object") return null;
  const b = value as Record<string, unknown>;
  if (!isString(b.fieldName, 100) || !isString(b.date, 10) || !DATE_RE.test(b.date)) return null;
  if (!isMinute(b.startMinute) || !isMinute(b.endMinute) || b.endMinute <= b.startMinute) return null;
  if (b.priceCents !== null && !(Number.isInteger(b.priceCents) && (b.priceCents as number) >= 0)) return null;
  if (typeof b.savedAt !== "number") return null;
  const pix = parsePix(b.pix);
  if (pix === undefined) return null;
  if (b.token !== undefined && !(typeof b.token === "string" && TOKEN_RE.test(b.token))) return null;
  // Ausente nas reservas salvas antes de existir o aluguel de bola.
  const ballRentalCents =
    Number.isInteger(b.ballRentalCents) && (b.ballRentalCents as number) > 0 ? (b.ballRentalCents as number) : null;
  const sandSport =
    b.sandSport === "volei" || b.sandSport === "beach_tenis" || b.sandSport === "futevolei" ? b.sandSport : null;
  return {
    fieldName: b.fieldName,
    date: b.date,
    startMinute: b.startMinute,
    endMinute: b.endMinute,
    priceCents: b.priceCents as number | null,
    ballRentalCents,
    sandSport,
    pix,
    awaitsMp: b.awaitsMp === true,
    savedAt: b.savedAt,
    ...(b.token ? { token: b.token as string } : {}),
  };
}

function write(slug: string, bookings: SavedBooking[]) {
  try {
    if (bookings.length === 0) window.localStorage.removeItem(storageKey(slug));
    else window.localStorage.setItem(storageKey(slug), JSON.stringify(bookings));
  } catch {
    // Armazenamento indisponível (modo privado, cota cheia): segue sem salvar.
  }
}

/** Reservas feitas neste aparelho que ainda não passaram; descarta as antigas. */
export function loadSavedBookings(slug: string, today: string): SavedBooking[] {
  let raw: unknown;
  try {
    raw = JSON.parse(window.localStorage.getItem(storageKey(slug)) ?? "[]");
  } catch {
    raw = [];
  }
  const all = Array.isArray(raw) ? raw.map(parseBooking).filter((b): b is SavedBooking => b !== null) : [];
  const upcoming = all
    .filter((b) => b.date >= today)
    .sort((a, b) => a.date.localeCompare(b.date) || a.startMinute - b.startMinute);
  if (upcoming.length !== (Array.isArray(raw) ? raw.length : 0)) write(slug, upcoming);
  return upcoming;
}

export function saveBooking(
  slug: string,
  today: string,
  booking: Ok["booking"],
  pix: Ok["pix"],
  token: string,
  awaitsMp = false,
) {
  const next = [
    ...loadSavedBookings(slug, today),
    { ...booking, pix, awaitsMp, token, savedAt: Date.now() },
  ]
    .sort((a, b) => a.savedAt - b.savedAt)
    .slice(-MAX_SAVED)
    .sort((a, b) => a.date.localeCompare(b.date) || a.startMinute - b.startMinute);
  write(slug, next);
  return next;
}
