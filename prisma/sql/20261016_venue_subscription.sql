-- Assinatura por arena (aditivo; só admin do sistema por enquanto)

ALTER TABLE "Venue" ADD COLUMN IF NOT EXISTS "subscriptionPlan" TEXT;
ALTER TABLE "Venue" ADD COLUMN IF NOT EXISTS "subscriptionStatus" TEXT;
ALTER TABLE "Venue" ADD COLUMN IF NOT EXISTS "currentPeriodEnd" TEXT;
