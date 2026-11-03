import { NextRequest, NextResponse } from "next/server";
import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/db";
import { decryptSecret } from "@/lib/secret-crypto";
import { fetchMpPayment } from "@/lib/mercadopago";
import { applyMpPaymentToBooking } from "@/lib/mp-payment";
import { publicChargeModeOf } from "@/lib/public-charge";

export const runtime = "nodejs";

function paymentIdFrom(req: NextRequest, body: unknown): string | null {
  const url = new URL(req.url);
  const fromQuery = url.searchParams.get("data.id") || url.searchParams.get("id");
  if (body && typeof body === "object") {
    const b = body as { type?: string; action?: string; data?: { id?: string | number }; id?: string | number };
    if (b.data?.id != null) return String(b.data.id);
    if (b.id != null && (b.type === "payment" || b.action?.startsWith("payment."))) return String(b.id);
  }
  const topic = url.searchParams.get("topic") || url.searchParams.get("type");
  if (fromQuery && (topic === "payment" || topic === "payment.created" || !topic)) return fromQuery;
  return fromQuery;
}

/**
 * Notificações do Mercado Pago.
 * `?venue=<slug>` vem da notification_url da preferência — identifica a conta da arena.
 * Sempre reconsulta a API com o token da arena; nunca confia só no body.
 */
export async function POST(req: NextRequest) {
  try {
    const url = new URL(req.url);
    const slug = url.searchParams.get("venue")?.trim() || "";
    if (!slug || !/^[a-z0-9-]{1,64}$/.test(slug)) {
      return NextResponse.json({ ok: true, ignored: "venue" });
    }

    let body: unknown = null;
    const contentType = req.headers.get("content-type") || "";
    if (contentType.includes("application/json")) {
      body = await req.json().catch(() => null);
    }

    const paymentId = paymentIdFrom(req, body);
    if (!paymentId || !/^[0-9]+$/.test(paymentId)) {
      return NextResponse.json({ ok: true, ignored: "no_payment" });
    }

    const venue = await prisma.venue.findUnique({
      where: { slug },
      select: { publicChargeMode: true, mpAccessTokenEnc: true },
    });
    if (!venue?.mpAccessTokenEnc || publicChargeModeOf(venue.publicChargeMode) !== "mercadopago") {
      return NextResponse.json({ ok: true, ignored: "venue_mp" });
    }

    let accessToken: string;
    try {
      accessToken = decryptSecret(venue.mpAccessTokenEnc);
    } catch {
      console.error("MP webhook: falha ao descriptografar token", slug);
      return NextResponse.json({ ok: false }, { status: 200 });
    }

    const payment = await fetchMpPayment(accessToken, paymentId);
    if (!payment.ok) {
      console.error("MP webhook: falha ao buscar payment", payment.error);
      return NextResponse.json({ ok: false }, { status: 200 });
    }

    const bookingId = payment.data.external_reference?.trim();
    if (!bookingId) {
      return NextResponse.json({ ok: true, ignored: "no_ref" });
    }

    // Garante que a reserva pertence a esta arena.
    const booking = await prisma.booking.findUnique({
      where: { id: bookingId },
      select: {
        id: true,
        field: { select: { venue: { select: { slug: true } } } },
      },
    });
    if (!booking || booking.field.venue.slug !== slug) {
      return NextResponse.json({ ok: true, ignored: "booking_mismatch" });
    }

    const applied = await applyMpPaymentToBooking(bookingId, payment.data);
    if (!applied.ok) {
      console.error("MP webhook: falha ao aplicar pagamento", applied.error);
      return NextResponse.json({ ok: false }, { status: 200 });
    }

    // revalidatePath pode falhar fora do contexto HTTP do Next; o pagamento já foi gravado.
    if (applied.changed) {
      try {
        revalidatePath(`/a/${slug}/admin`);
        revalidatePath(`/a/${slug}/reservar`);
      } catch (err) {
        console.error("MP webhook: revalidatePath falhou (pagamento já aplicado)", err);
      }
    }

    return NextResponse.json({ ok: true, bookingId, changed: applied.changed });
  } catch (err) {
    console.error("Mercado Pago webhook error:", err);
    return NextResponse.json({ ok: false }, { status: 200 });
  }
}

export async function GET() {
  return NextResponse.json({ ok: true, service: "arenaops-mercadopago-webhook" });
}
