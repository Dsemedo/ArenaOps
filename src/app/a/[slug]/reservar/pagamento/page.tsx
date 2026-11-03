import type { ReactNode } from "react";
import Link from "next/link";
import { prisma } from "@/lib/db";
import { syncBookingPaymentFromMp } from "@/lib/mp-payment";
import { createHash } from "node:crypto";
import { formatDateLabel, minuteToTime } from "@/lib/time";
import { formatBRL } from "@/lib/money";
import { PayAgainButton } from "@/components/mp-pay-again";

function hashStatusToken(token: string) {
  return createHash("sha256").update(token).digest("hex");
}

const TOKEN_RE = /^[A-Za-z0-9_-]{43}$/;

export default async function PublicPaymentReturnPage({
  params,
  searchParams,
}: {
  params: Promise<{ slug: string }>;
  searchParams: Promise<{
    status?: string;
    booking?: string;
    token?: string;
    payment_id?: string;
    collection_id?: string;
  }>;
}) {
  const { slug } = await params;
  const sp = await searchParams;

  if (!/^[a-z0-9-]{1,64}$/.test(slug)) {
    return <ReturnShell title="Pagamento" body="Link inválido." />;
  }

  const bookingId = typeof sp.booking === "string" ? sp.booking : "";
  const token = typeof sp.token === "string" ? sp.token : "";
  if (!bookingId || !TOKEN_RE.test(token)) {
    return (
      <ReturnShell
        title="Pagamento"
        body="Não encontramos os dados desta reserva. Volte à página de reservas ou fale com a arena."
        href={`/a/${slug}/reservar`}
      />
    );
  }

  const booking = await prisma.booking.findFirst({
    where: {
      id: bookingId,
      publicTokenHash: hashStatusToken(token),
      source: "public",
      field: { venue: { slug } },
    },
    select: {
      id: true,
      status: true,
      paymentStatus: true,
      priceCents: true,
      date: true,
      startMinute: true,
      endMinute: true,
      ownerConfirmedAt: true,
      field: { select: { name: true, venue: { select: { name: true } } } },
    },
  });

  if (!booking) {
    return (
      <ReturnShell
        title="Reserva não encontrada"
        body="Esse link de pagamento não é válido. Fale com a arena."
        href={`/a/${slug}/reservar`}
      />
    );
  }

  const paymentId =
    (typeof sp.payment_id === "string" && /^\d+$/.test(sp.payment_id) && sp.payment_id) ||
    (typeof sp.collection_id === "string" && /^\d+$/.test(sp.collection_id) && sp.collection_id) ||
    null;

  // Reconcilia com a API (fonte da verdade); o ?status= da URL não decide sozinho.
  if (booking.status !== "cancelled" && booking.paymentStatus !== "paid") {
    await syncBookingPaymentFromMp(booking.id, paymentId);
  }

  const fresh = await prisma.booking.findUnique({
    where: { id: booking.id },
    select: {
      status: true,
      paymentStatus: true,
      priceCents: true,
      date: true,
      startMinute: true,
      endMinute: true,
      ownerConfirmedAt: true,
      field: { select: { name: true } },
    },
  });
  if (!fresh) {
    return <ReturnShell title="Pagamento" body="Reserva não encontrada." href={`/a/${slug}/reservar`} />;
  }

  const summary = `${fresh.field.name} · ${formatDateLabel(fresh.date)} · ${minuteToTime(fresh.startMinute)}–${minuteToTime(fresh.endMinute)}${
    fresh.priceCents !== null ? ` · ${formatBRL(fresh.priceCents)}` : ""
  }`;

  if (fresh.status === "cancelled") {
    return (
      <ReturnShell
        title="Reserva cancelada"
        body={`${summary}. Esta reserva não está mais ativa.`}
        href={`/a/${slug}/reservar`}
      />
    );
  }

  if (fresh.paymentStatus === "paid" || fresh.ownerConfirmedAt) {
    return (
      <ReturnShell
        title="Pagamento confirmado"
        body={`${summary}. Sua reserva está confirmada. Guarde este horário — a arena já foi avisada.`}
        href={`/a/${slug}/reservar`}
        tone="success"
      />
    );
  }

  if (fresh.paymentStatus === "failed" || sp.status === "failure") {
    return (
      <ReturnShell
        title="Pagamento não concluído"
        body={`${summary}. Você pode tentar de novo pelo Mercado Pago.`}
        href={`/a/${slug}/reservar`}
        tone="danger"
      >
        <PayAgainButton slug={slug} statusToken={token} />
      </ReturnShell>
    );
  }

  return (
    <ReturnShell
      title="Pagamento em análise"
      body={`${summary}. Se você pagou com Pix, a confirmação pode levar alguns minutos. Esta página atualiza sozinha quando o pagamento cair.`}
      href={`/a/${slug}/reservar`}
      tone="amber"
    >
      <PayAgainButton slug={slug} statusToken={token} label="Abrir Mercado Pago de novo" />
    </ReturnShell>
  );
}

function ReturnShell({
  title,
  body,
  href,
  tone = "default",
  children,
}: {
  title: string;
  body: string;
  href?: string;
  tone?: "default" | "success" | "danger" | "amber";
  children?: ReactNode;
}) {
  const box =
    tone === "success"
      ? "border-turf/30 bg-lime-soft/60"
      : tone === "danger"
        ? "border-danger/30 bg-danger/5"
        : tone === "amber"
          ? "border-amber-200 bg-amber-50"
          : "border-line bg-white/80";

  return (
    <main className="field-atmosphere flex min-h-dvh items-center justify-center px-6 py-10">
      <div className={`w-full max-w-md space-y-4 rounded-2xl border p-5 ${box}`}>
        <h1 className="font-display text-2xl font-bold text-ink">{title}</h1>
        <p className="text-sm text-ink">{body}</p>
        {children}
        {href && (
          <Link
            href={href}
            className="inline-flex w-full items-center justify-center rounded-xl bg-turf px-4 py-2.5 text-sm font-bold text-on-turf transition hover:brightness-110"
          >
            Voltar às reservas
          </Link>
        )}
      </div>
    </main>
  );
}
