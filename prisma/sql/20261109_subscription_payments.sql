-- Assinatura ArenaOps: valor combinado por arena e pagamentos registrados pelo admin do sistema. Aditivo.
ALTER TABLE "Venue" ADD COLUMN IF NOT EXISTS "subscriptionPriceCents" INTEGER;

CREATE TABLE IF NOT EXISTS "SubscriptionPayment" (
  "id" TEXT NOT NULL,
  "venueId" TEXT NOT NULL,
  "paidOn" TEXT NOT NULL,
  "amountCents" INTEGER NOT NULL,
  "method" TEXT NOT NULL,
  "plan" TEXT NOT NULL,
  "periodStart" TEXT NOT NULL,
  "periodEnd" TEXT NOT NULL,
  "partial" BOOLEAN NOT NULL DEFAULT false,
  "note" TEXT,
  "previousPeriodEnd" TEXT,
  "previousStatus" TEXT,
  "createdById" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "voidedAt" TIMESTAMP(3),
  CONSTRAINT "SubscriptionPayment_pkey" PRIMARY KEY ("id")
);

CREATE INDEX IF NOT EXISTS "SubscriptionPayment_venueId_createdAt_idx" ON "SubscriptionPayment"("venueId", "createdAt");
CREATE INDEX IF NOT EXISTS "SubscriptionPayment_paidOn_idx" ON "SubscriptionPayment"("paidOn");

DO $$ BEGIN
  ALTER TABLE "SubscriptionPayment" ADD CONSTRAINT "SubscriptionPayment_venueId_fkey"
    FOREIGN KEY ("venueId") REFERENCES "Venue"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  ALTER TABLE "SubscriptionPayment" ADD CONSTRAINT "SubscriptionPayment_createdById_fkey"
    FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
