-- Parcelas esperadas de um ciclo do plano (ex.: trimestral em 3x no cartão).
-- kind no pagamento: tuition (mensalidade) | fee (multa / residual no encerramento).

ALTER TABLE "ClassPayment" ADD COLUMN IF NOT EXISTS "kind" TEXT NOT NULL DEFAULT 'tuition';

CREATE TABLE IF NOT EXISTS "ClassPlanInstallment" (
  "id" TEXT NOT NULL,
  "venueId" TEXT NOT NULL,
  "studentId" TEXT NOT NULL,
  "periodStart" TEXT NOT NULL,
  "periodEnd" TEXT NOT NULL,
  "sequence" INTEGER NOT NULL,
  "dueOn" TEXT NOT NULL,
  "amountCents" INTEGER NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'expected',
  "paymentId" TEXT,
  "cancelledAt" TIMESTAMP(3),
  "cancelReason" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "ClassPlanInstallment_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "ClassPlanInstallment_studentId_periodStart_sequence_key"
  ON "ClassPlanInstallment"("studentId", "periodStart", "sequence");
CREATE UNIQUE INDEX IF NOT EXISTS "ClassPlanInstallment_paymentId_key"
  ON "ClassPlanInstallment"("paymentId");
CREATE INDEX IF NOT EXISTS "ClassPlanInstallment_studentId_status_idx"
  ON "ClassPlanInstallment"("studentId", "status");
CREATE INDEX IF NOT EXISTS "ClassPlanInstallment_venueId_idx"
  ON "ClassPlanInstallment"("venueId");

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'ClassPlanInstallment_venueId_fkey'
  ) THEN
    ALTER TABLE "ClassPlanInstallment"
      ADD CONSTRAINT "ClassPlanInstallment_venueId_fkey"
      FOREIGN KEY ("venueId") REFERENCES "Venue"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'ClassPlanInstallment_studentId_fkey'
  ) THEN
    ALTER TABLE "ClassPlanInstallment"
      ADD CONSTRAINT "ClassPlanInstallment_studentId_fkey"
      FOREIGN KEY ("studentId") REFERENCES "ClassStudent"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'ClassPlanInstallment_paymentId_fkey'
  ) THEN
    ALTER TABLE "ClassPlanInstallment"
      ADD CONSTRAINT "ClassPlanInstallment_paymentId_fkey"
      FOREIGN KEY ("paymentId") REFERENCES "ClassPayment"("id") ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;
END $$;
