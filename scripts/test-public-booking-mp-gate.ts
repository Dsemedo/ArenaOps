/**
 * Testa o gate de createPublicBookingAction com MP ligado sem preço / sem token.
 * Não chama a API real do Mercado Pago.
 */
import { PrismaClient } from "@prisma/client";
import { encryptSecret } from "../src/lib/secret-crypto";
import { addDaysISO, nowInArenaTimeZone } from "../src/lib/time";

process.env.SESSION_SECRET ||= "local-dev-session-secret-at-least-32-chars-ok";
process.env.FEATURE_PUBLIC_BOOKING = "*";

const prisma = new PrismaClient();
let passed = 0;
let failed = 0;

function ok(n: string) {
  passed += 1;
  console.log(`  ✓ ${n}`);
}
function fail(n: string, d: unknown) {
  failed += 1;
  console.error(`  ✗ ${n}`, d);
}

async function main() {
  console.log("\n== gate reserva pública + MP ==");
  const { createPublicBookingAction } = await import("../src/lib/public-actions");

  const venue = await prisma.venue.findUniqueOrThrow({
    where: { slug: "bora-bola" },
    include: { fields: { where: { active: true }, orderBy: { sortOrder: "asc" } } },
  });
  const field = venue.fields[0];
  const now = nowInArenaTimeZone();
  // Dentro da janela de 14 dias; horário noturno com antecedência folgada.
  const date = addDaysISO(now.date, 3);
  const startMinute = 20 * 60; // 20:00

  // Garante preço no campo
  await prisma.field.update({
    where: { id: field.id },
    data: { hourlyPriceCents: 16000 },
  });

  // MP ligado sem token → erro amigável
  await prisma.venue.update({
    where: { id: venue.id },
    data: {
      publicBookingEnabled: true,
      publicChargeMode: "mercadopago",
      mpAccessTokenEnc: null,
      mpTokenHint: null,
      publicMinNoticeMorningMinutes: 30,
      publicMinNoticeAfternoonMinutes: 30,
      publicMinNoticeEveningMinutes: 30,
    },
  });

  const fd = () => {
    const f = new FormData();
    f.set("fieldId", field.id);
    f.set("date", date);
    f.set("startMinute", String(startMinute));
    f.set("durationMinutes", "60");
    f.set("responsibleName", "Teste Gate");
    f.set("customerPhone", "11987654321");
    f.set("website", ""); // honeypot vazio
    return f;
  };

  const noToken = await createPublicBookingAction("bora-bola", fd());
  if (!noToken.ok && noToken.error.toLowerCase().includes("pagamento")) ok("MP sem token recusa");
  else fail("MP sem token recusa", noToken);

  // MP ligado com token, mas preço zero/null no campo → recusa
  await prisma.field.update({ where: { id: field.id }, data: { hourlyPriceCents: null } });
  await prisma.venue.update({
    where: { id: venue.id },
    data: {
      publicChargeMode: "mercadopago",
      mpAccessTokenEnc: encryptSecret("TEST-" + "z".repeat(40)),
      mpTokenHint: "••••zzzz",
    },
  });
  const noPrice = await createPublicBookingAction("bora-bola", fd());
  if (!noPrice.ok && noPrice.error.toLowerCase().includes("valor")) ok("MP sem preço recusa");
  else fail("MP sem preço recusa", noPrice);

  // Modo none: o gate de preço do MP não dispara (headers() do Next impede criar a reserva fora do request).
  await prisma.venue.update({
    where: { id: venue.id },
    data: { publicChargeMode: "none", mpAccessTokenEnc: null, mpTokenHint: null },
  });
  await prisma.field.update({ where: { id: field.id }, data: { hourlyPriceCents: null } });
  // Reusa a mesma chamada: se cair em "headers outside request", o gate de MP já foi ultrapassado.
  try {
    const noneMode = await createPublicBookingAction("bora-bola", fd());
    if (noneMode.ok || (noneMode.ok === false && !noneMode.error.toLowerCase().includes("valor"))) {
      ok("modo none não exige preço do MP");
      if (noneMode.ok) {
        await prisma.booking.deleteMany({
          where: { fieldId: field.id, date, startMinute, source: "public", responsibleName: "Teste Gate" },
        });
      }
    } else {
      fail("modo none não exige preço do MP", noneMode);
    }
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    if (msg.includes("headers") || msg.includes("request scope")) {
      ok("modo none passou do gate MP (parou no headers fora do Next)");
    } else {
      fail("modo none não exige preço do MP", err);
    }
  }

  // Restaura
  await prisma.field.update({ where: { id: field.id }, data: { hourlyPriceCents: 16000 } });
  await prisma.venue.update({
    where: { id: venue.id },
    data: { publicBookingEnabled: true, publicChargeMode: "none" },
  });

  console.log(`\nResultado gate: ${passed} ok, ${failed} falha(s)`);
  if (failed > 0) process.exit(1);
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
