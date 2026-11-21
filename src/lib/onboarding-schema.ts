import { prisma } from "./db";

let ensured: Promise<void> | null = null;

/**
 * Garante as colunas de onboarding no Postgres (idempotente).
 * Roda no app com a DATABASE_URL da Vercel/Neon — o agente local
 * nem sempre tem essas credenciais.
 */
export function ensureOnboardingSchema(): Promise<void> {
  if (!ensured) {
    ensured = apply().catch((err) => {
      ensured = null;
      throw err;
    });
  }
  return ensured;
}

async function apply() {
  await prisma.$executeRawUnsafe(`
    ALTER TABLE "Venue"
      ADD COLUMN IF NOT EXISTS "founderOnboardingCompletedAt" TIMESTAMP(3)
  `);
  await prisma.$executeRawUnsafe(`
    ALTER TABLE "VenueMember"
      ADD COLUMN IF NOT EXISTS "onboardedAt" TIMESTAMP(3)
  `);
  await prisma.$executeRawUnsafe(`
    UPDATE "Venue"
    SET "founderOnboardingCompletedAt" = CURRENT_TIMESTAMP
    WHERE "founderOnboardingCompletedAt" IS NULL
      AND "createdAt" < TIMESTAMPTZ '2026-11-21 18:00:00+00'
  `);
  await prisma.$executeRawUnsafe(`
    UPDATE "VenueMember"
    SET "onboardedAt" = CURRENT_TIMESTAMP
    WHERE "onboardedAt" IS NULL
      AND "createdAt" < TIMESTAMPTZ '2026-11-21 18:00:00+00'
  `);
}
