-- Onboarding: fundador (por arena) + dono/gerente (por vínculo)

ALTER TABLE "Venue"
  ADD COLUMN IF NOT EXISTS "founderOnboardingCompletedAt" TIMESTAMP(3);

ALTER TABLE "VenueMember"
  ADD COLUMN IF NOT EXISTS "onboardedAt" TIMESTAMP(3);

-- Arenas e vínculos anteriores a este patch não reabrem o passo a passo.
-- Novos (createdAt depois do corte) ficam NULL até concluir o onboarding.
UPDATE "Venue"
SET "founderOnboardingCompletedAt" = CURRENT_TIMESTAMP
WHERE "founderOnboardingCompletedAt" IS NULL
  AND "createdAt" < TIMESTAMPTZ '2026-11-21 18:00:00+00';

UPDATE "VenueMember"
SET "onboardedAt" = CURRENT_TIMESTAMP
WHERE "onboardedAt" IS NULL
  AND "createdAt" < TIMESTAMPTZ '2026-11-21 18:00:00+00';
