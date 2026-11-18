import { appBaseUrl } from "./email";
import { minuteToTime } from "./time";

const MP_API = "https://api.mercadopago.com";

export type MpPreferenceInput = {
  accessToken: string;
  bookingId: string;
  slug: string;
  statusToken: string;
  title: string;
  description: string;
  priceCents: number;
  payerName: string;
  payerPhone: string;
  /** Sufixo para nova preferência da mesma reserva (retry). */
  idempotencySuffix?: string;
};

export type MpPreferenceResult = {
  id: string;
  checkoutUrl: string;
};

export type MpPayment = {
  id: number | string;
  status: string;
  status_detail?: string;
  external_reference?: string | null;
  transaction_amount?: number;
  payment_method_id?: string;
  preference_id?: string | null;
};

type MpErrorBody = { message?: string; error?: string; cause?: unknown };

async function mpFetch<T>(
  accessToken: string,
  path: string,
  init?: RequestInit & { idempotencyKey?: string },
): Promise<{ ok: true; data: T } | { ok: false; error: string; status: number }> {
  const headers: Record<string, string> = {
    Authorization: `Bearer ${accessToken}`,
    "Content-Type": "application/json",
    Accept: "application/json",
  };
  if (init?.idempotencyKey) headers["X-Idempotency-Key"] = init.idempotencyKey;

  let res: Response;
  try {
    res = await fetch(`${MP_API}${path}`, {
      ...init,
      headers: { ...headers, ...(init?.headers as Record<string, string> | undefined) },
      cache: "no-store",
    });
  } catch {
    return { ok: false, error: "Não foi possível falar com o Mercado Pago. Tente de novo.", status: 0 };
  }

  const text = await res.text();
  let body: unknown = null;
  if (text) {
    try {
      body = JSON.parse(text);
    } catch {
      body = null;
    }
  }

  if (!res.ok) {
    const err = body as MpErrorBody | null;
    const msg = err?.message || err?.error || `Mercado Pago recusou a requisição (${res.status}).`;
    return { ok: false, error: msg, status: res.status };
  }

  return { ok: true, data: body as T };
}

/** Confere se o Access Token responde (GET /users/me). */
export async function validateMpAccessToken(
  accessToken: string,
): Promise<{ ok: true; userId: number | string } | { ok: false; error: string }> {
  const result = await mpFetch<{ id: number | string }>(accessToken, "/users/me");
  if (!result.ok) {
    if (result.status === 401 || result.status === 403) {
      return { ok: false, error: "Access Token inválido. Confira no painel do Mercado Pago." };
    }
    return { ok: false, error: result.error };
  }
  return { ok: true, userId: result.data.id };
}

function phoneParts(phone: string): { area_code: string; number: string } | undefined {
  const d = phone.replace(/\D/g, "");
  const local = d.startsWith("55") && d.length >= 12 ? d.slice(2) : d;
  if (local.length < 10) return undefined;
  return { area_code: local.slice(0, 2), number: local.slice(2) };
}

/** Minutos para o cliente concluir o pagamento no Mercado Pago antes de liberar o horário. */
export const MP_CHECKOUT_EXPIRE_MINUTES = 30;

/**
 * Cria preferência Checkout Pro (Pix + cartão, conforme a conta da arena; sem boleto).
 * O dinheiro cai na conta dona do Access Token.
 */
export async function createCheckoutPreference(
  input: MpPreferenceInput,
): Promise<{ ok: true; data: MpPreferenceResult } | { ok: false; error: string }> {
  if (!Number.isInteger(input.priceCents) || input.priceCents <= 0) {
    return { ok: false, error: "Valor da reserva inválido para cobrança online." };
  }

  const base = appBaseUrl();
  // O MP recusa auto_return com back_url http (localhost) e não alcança webhook fora da internet.
  const publicHttps = base.startsWith("https://");
  const returnBase = `${base}/a/${encodeURIComponent(input.slug)}/reservar/pagamento`;
  const qs = `booking=${encodeURIComponent(input.bookingId)}&token=${encodeURIComponent(input.statusToken)}`;
  const now = new Date();
  const expiresAt = new Date(now.getTime() + MP_CHECKOUT_EXPIRE_MINUTES * 60_000);

  const body = {
    items: [
      {
        id: input.bookingId,
        title: input.title.slice(0, 120),
        description: input.description.slice(0, 250),
        quantity: 1,
        currency_id: "BRL",
        unit_price: Math.round(input.priceCents) / 100,
        category_id: "services",
      },
    ],
    payer: {
      name: input.payerName.slice(0, 80),
      phone: phoneParts(input.payerPhone),
    },
    payment_methods: {
      excluded_payment_types: [{ id: "ticket" }],
    },
    expires: true,
    expiration_date_from: now.toISOString(),
    expiration_date_to: expiresAt.toISOString(),
    external_reference: input.bookingId,
    // slug na query: no multi-tenant sabemos qual Access Token usar para validar o pagamento.
    ...(publicHttps && {
      notification_url: `${base}/api/webhooks/mercadopago?venue=${encodeURIComponent(input.slug)}`,
    }),
    back_urls: {
      success: `${returnBase}?status=success&${qs}`,
      failure: `${returnBase}?status=failure&${qs}`,
      pending: `${returnBase}?status=pending&${qs}`,
    },
    ...(publicHttps && { auto_return: "approved" }),
    statement_descriptor: "ARENAOPS",
    metadata: {
      booking_id: input.bookingId,
      venue_slug: input.slug,
    },
  };

  const result = await mpFetch<{
    id: string;
    init_point?: string;
    sandbox_init_point?: string;
  }>(input.accessToken, "/checkout/preferences", {
    method: "POST",
    body: JSON.stringify(body),
    idempotencyKey: `pref-${input.bookingId}${input.idempotencySuffix ? `-${input.idempotencySuffix}` : ""}`,
  });

  if (!result.ok) return { ok: false, error: result.error };

  const tokenLooksTest = input.accessToken.trim().startsWith("TEST-");
  const checkoutUrl = tokenLooksTest
    ? result.data.sandbox_init_point || result.data.init_point
    : result.data.init_point || result.data.sandbox_init_point;

  if (!result.data.id || !checkoutUrl) {
    return { ok: false, error: "Mercado Pago não devolveu o link de pagamento." };
  }

  return { ok: true, data: { id: result.data.id, checkoutUrl } };
}

export async function fetchMpPayment(
  accessToken: string,
  paymentId: string,
): Promise<{ ok: true; data: MpPayment } | { ok: false; error: string }> {
  const result = await mpFetch<MpPayment>(accessToken, `/v1/payments/${encodeURIComponent(paymentId)}`);
  if (!result.ok) return { ok: false, error: result.error };
  return { ok: true, data: result.data };
}

/** Busca pagamentos ligados à reserva (external_reference = bookingId). */
export async function searchMpPaymentsByExternalReference(
  accessToken: string,
  bookingId: string,
): Promise<{ ok: true; data: MpPayment[] } | { ok: false; error: string }> {
  const q = new URLSearchParams({
    external_reference: bookingId,
    sort: "date_created",
    criteria: "desc",
  });
  const result = await mpFetch<{ results?: MpPayment[] }>(
    accessToken,
    `/v1/payments/search?${q.toString()}`,
  );
  if (!result.ok) return { ok: false, error: result.error };
  return { ok: true, data: result.data.results ?? [] };
}

export function bookingCheckoutTitle(input: {
  venueName: string;
  fieldName: string;
  date: string;
  startMinute: number;
  endMinute: number;
}): string {
  return `Reserva ${input.fieldName} · ${input.date} ${minuteToTime(input.startMinute)}–${minuteToTime(input.endMinute)}`;
}

export function bookingCheckoutDescription(venueName: string): string {
  return `Pagamento da reserva em ${venueName} via ArenaOps`;
}
