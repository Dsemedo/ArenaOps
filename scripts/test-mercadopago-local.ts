/**
 * Suite local de regressão do Mercado Pago (sem chamar a API real do MP).
 * Roda contra o Postgres local seedado.
 *
 * Uso: pnpm exec tsx scripts/test-mercadopago-local.ts
 */
import { createHash, randomBytes } from "node:crypto";
import { PrismaClient } from "@prisma/client";
import { encryptSecret, decryptSecret, secretHint } from "../src/lib/secret-crypto";
import {
  isPublicChargeMode,
  publicChargeModeOf,
  publicChargeModeLabel,
  bookingPaymentStatusLabel,
} from "../src/lib/public-charge";
import { applyMpPaymentToBooking } from "../src/lib/mp-payment";
import { paymentMethodLabel } from "../src/lib/payment";
import { bookingCheckoutTitle, bookingCheckoutDescription } from "../src/lib/mercadopago";

process.env.SESSION_SECRET ||= "local-dev-session-secret-at-least-32-chars-ok";

const prisma = new PrismaClient();
let failed = 0;
let passed = 0;

function ok(name: string) {
  passed += 1;
  console.log(`  ✓ ${name}`);
}

function fail(name: string, detail: unknown) {
  failed += 1;
  console.error(`  ✗ ${name}`);
  console.error(`    `, detail);
}

function assert(name: string, cond: boolean, detail?: unknown) {
  if (cond) ok(name);
  else fail(name, detail ?? "assertion failed");
}

async function section(title: string, fn: () => Promise<void> | void) {
  console.log(`\n== ${title} ==`);
  await fn();
}

async function main() {
  await section("secret-crypto", () => {
    const plain = "APP_USR-test-token-abcdefghijklmnopqrstuvwxyz";
    const enc = encryptSecret(plain);
    assert("ciphertext diferente do plaintext", enc !== plain);
    assert("formato v1", enc.startsWith("v1:"));
    assert("decrypt roundtrip", decryptSecret(enc) === plain);
    assert("dois encrypts diferem (IV)", encryptSecret(plain) !== enc);
    assert("hint mascara", secretHint(plain).startsWith("••••") && secretHint(plain).endsWith(plain.slice(-4)));
    try {
      decryptSecret("lixo");
      fail("decrypt inválido deve lançar", "não lançou");
    } catch {
      ok("decrypt inválido lança");
    }
  });

  await section("public-charge helpers", () => {
    assert("mode pix válido", isPublicChargeMode("pix_static"));
    assert("mode mp válido", isPublicChargeMode("mercadopago"));
    assert("mode lixo inválido", !isPublicChargeMode("pix"));
    assert("fallback none", publicChargeModeOf("xyz") === "none");
    assert("label mp", publicChargeModeLabel("mercadopago").includes("Mercado"));
    assert("label awaiting", bookingPaymentStatusLabel("awaiting_payment") === "Aguardando pagamento");
    assert("payment method mp", paymentMethodLabel("mercadopago") === "Mercado Pago");
    assert(
      "checkout title",
      bookingCheckoutTitle({
        venueName: "Arena",
        fieldName: "Campo 1",
        date: "2026-11-01",
        startMinute: 1140,
        endMinute: 1200,
      }).includes("Campo 1"),
    );
    assert("checkout desc", bookingCheckoutDescription("Bora").includes("Bora"));
  });

  await section("schema + seed", async () => {
    const venue = await prisma.venue.findUnique({ where: { slug: "bora-bola" } });
    assert("venue seed existe", !!venue);
    assert("charge mode default none/pix", !!venue && ["none", "pix_static"].includes(venue.publicChargeMode));
    assert("colunas mp existem", venue !== null && "mpAccessTokenEnc" in venue);
  });

  await section("persistência do modo MP (XOR)", async () => {
    const token = "TEST-" + "x".repeat(40);
    const enc = encryptSecret(token);
    await prisma.venue.update({
      where: { slug: "bora-bola" },
      data: {
        publicChargeMode: "mercadopago",
        mpAccessTokenEnc: enc,
        mpTokenHint: secretHint(token),
        // Pix pode continuar no banco, mas o modo ativo é MP
        pixKey: "11144477735",
        pixKeyType: "cpf",
        pixReceiverName: "Bora Bola",
        pixCity: "Sao Paulo",
      },
    });
    const v = await prisma.venue.findUniqueOrThrow({ where: { slug: "bora-bola" } });
    assert("modo mercadopago", v.publicChargeMode === "mercadopago");
    assert("token decryptável", decryptSecret(v.mpAccessTokenEnc!) === token);
    assert("pix ainda no banco (dado histórico)", !!v.pixKey);
    assert("modo efetivo público = mp (não pix)", publicChargeModeOf(v.publicChargeMode) === "mercadopago");

    await prisma.venue.update({
      where: { slug: "bora-bola" },
      data: { publicChargeMode: "pix_static" },
    });
    const v2 = await prisma.venue.findUniqueOrThrow({ where: { slug: "bora-bola" } });
    assert("troca para pix_static", v2.publicChargeMode === "pix_static");
    assert("token MP permanece guardado", !!v2.mpAccessTokenEnc);

    await prisma.venue.update({
      where: { slug: "bora-bola" },
      data: { publicChargeMode: "none" },
    });
    assert(
      "modo none",
      (await prisma.venue.findUniqueOrThrow({ where: { slug: "bora-bola" } })).publicChargeMode === "none",
    );
  });

  await section("applyMpPaymentToBooking (auto-confirmação)", async () => {
    const venue = await prisma.venue.findUniqueOrThrow({
      where: { slug: "bora-bola" },
      include: { fields: { take: 1 } },
    });
    const field = venue.fields[0];
    const token = randomBytes(32).toString("base64url");
    const booking = await prisma.booking.create({
      data: {
        fieldId: field.id,
        date: "2099-01-15",
        startMinute: 1200,
        endMinute: 1260,
        responsibleName: "Cliente Teste",
        customerPhone: "(11) 98888-0000",
        paymentMethod: "mercadopago",
        paymentStatus: "awaiting_payment",
        status: "confirmed",
        source: "public",
        priceCents: 15000,
        publicTokenHash: createHash("sha256").update(token).digest("hex"),
        ownerConfirmedAt: null,
      },
    });

    const pending = await applyMpPaymentToBooking(booking.id, {
      id: 1001,
      status: "pending",
      external_reference: booking.id,
    });
    assert("pending ok", pending.ok === true);
    let row = await prisma.booking.findUniqueOrThrow({ where: { id: booking.id } });
    assert("pending mantém awaiting", row.paymentStatus === "awaiting_payment");
    assert("pending não confirma dono", row.ownerConfirmedAt === null);

    const rejected = await applyMpPaymentToBooking(booking.id, {
      id: 1002,
      status: "rejected",
      external_reference: booking.id,
    });
    assert("rejected ok", rejected.ok === true);
    row = await prisma.booking.findUniqueOrThrow({ where: { id: booking.id } });
    assert("rejected = failed", row.paymentStatus === "failed");
    assert("rejected não confirma", row.ownerConfirmedAt === null);

    const noRef = await applyMpPaymentToBooking(booking.id, {
      id: 2001,
      status: "approved",
      external_reference: null,
      transaction_amount: 150,
    });
    assert("approved sem external_reference recusa", noRef.ok === false);
    const cheap = await applyMpPaymentToBooking(booking.id, {
      id: 2002,
      status: "approved",
      external_reference: booking.id,
      transaction_amount: 1,
    });
    assert("approved com valor menor recusa", cheap.ok === false);
    row = await prisma.booking.findUniqueOrThrow({ where: { id: booking.id } });
    assert("tentativas recusadas não pagam", row.paymentStatus === "failed" && row.ownerConfirmedAt === null);

    const approved = await applyMpPaymentToBooking(booking.id, {
      id: 1003,
      status: "approved",
      external_reference: booking.id,
      transaction_amount: 150,
    });
    assert("approved ok", approved.ok === true);
    assert("approved changed", approved.ok && approved.changed === true);
    row = await prisma.booking.findUniqueOrThrow({ where: { id: booking.id } });
    assert("approved = paid", row.paymentStatus === "paid");
    assert("approved confirma dono", row.ownerConfirmedAt !== null);
    assert("approved grava payment id", row.mpPaymentId === "1003");
    assert("paidAt preenchido", row.paidAt !== null);

    const again = await applyMpPaymentToBooking(booking.id, {
      id: 1003,
      status: "approved",
      external_reference: booking.id,
      transaction_amount: 150,
    });
    assert("idempotente", again.ok === true && again.changed === false);

    // chargeback não rebaixa pago
    const charged = await applyMpPaymentToBooking(booking.id, {
      id: 1003,
      status: "charged_back",
      external_reference: booking.id,
    });
    assert("chargeback não rebaixa", charged.ok === true);
    row = await prisma.booking.findUniqueOrThrow({ where: { id: booking.id } });
    assert("continua paid após chargeback", row.paymentStatus === "paid");

    await prisma.booking.delete({ where: { id: booking.id } });
  });

  await section("webhook route (com fetch mockado)", async () => {
    const venue = await prisma.venue.findUniqueOrThrow({
      where: { slug: "bora-bola" },
      include: { fields: { take: 1 } },
    });
    const enc = encryptSecret("TEST-" + "y".repeat(40));
    await prisma.venue.update({
      where: { id: venue.id },
      data: { publicChargeMode: "mercadopago", mpAccessTokenEnc: enc, mpTokenHint: "••••test" },
    });

    const booking = await prisma.booking.create({
      data: {
        fieldId: venue.fields[0].id,
        date: "2099-02-01",
        startMinute: 1100,
        endMinute: 1160,
        responsibleName: "Webhook Teste",
        customerPhone: "(11) 97777-0000",
        paymentMethod: "mercadopago",
        paymentStatus: "awaiting_payment",
        status: "confirmed",
        source: "public",
        priceCents: 20000,
        publicTokenHash: createHash("sha256").update(randomBytes(32)).digest("hex"),
      },
    });

    const originalFetch = globalThis.fetch;
    globalThis.fetch = (async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes("/v1/payments/999888")) {
        return new Response(
          JSON.stringify({
            id: 999888,
            status: "approved",
            external_reference: booking.id,
            transaction_amount: 200,
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      }
      return new Response("not found", { status: 404 });
    }) as typeof fetch;

    try {
      const { POST } = await import("../src/app/api/webhooks/mercadopago/route");
      const req = new Request(
        `http://localhost:3000/api/webhooks/mercadopago?venue=bora-bola`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ type: "payment", data: { id: "999888" } }),
        },
      );
      const res = await POST(req as never);
      const body = await res.json();
      assert("webhook 200", res.status === 200);
      assert("webhook bookingId", body.bookingId === booking.id);

      const row = await prisma.booking.findUniqueOrThrow({ where: { id: booking.id } });
      assert("webhook pagou", row.paymentStatus === "paid");
      assert("webhook confirmou", row.ownerConfirmedAt !== null);

      // venue mismatch
      const bad = await POST(
        new Request(`http://localhost:3000/api/webhooks/mercadopago?venue=nao-existe`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ type: "payment", data: { id: "999888" } }),
        }) as never,
      );
      assert("webhook venue inexistente ok", bad.status === 200);
    } finally {
      globalThis.fetch = originalFetch;
      await prisma.booking.delete({ where: { id: booking.id } }).catch(() => undefined);
      await prisma.venue.update({
        where: { id: venue.id },
        data: { publicChargeMode: "none", mpAccessTokenEnc: null, mpTokenHint: null },
      });
    }
  });

  await section("createCheckoutPreference (token inválido)", async () => {
    const { createCheckoutPreference } = await import("../src/lib/mercadopago");
    const result = await createCheckoutPreference({
      accessToken: "TEST-token-invalido-curto-mas-passou-minimo-xxxxx",
      bookingId: "booking_fake",
      slug: "bora-bola",
      statusToken: "a".repeat(43),
      title: "Teste",
      description: "Teste",
      priceCents: 10000,
      payerName: "João",
      payerPhone: "11999999999",
    });
    assert("preferência com token inválido falha", result.ok === false);
  });

  console.log(`\nResultado: ${passed} ok, ${failed} falha(s)`);
  if (failed > 0) process.exit(1);
}

main()
  .catch((err) => {
    console.error(err);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
