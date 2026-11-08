-- Turmas cobradas pela arena: matrícula do aluno, pagamentos e tolerância. Tudo aditivo; padrão = como antes.
ALTER TABLE "Venue" ADD COLUMN IF NOT EXISTS "classGraceDays" INTEGER NOT NULL DEFAULT 5;
ALTER TABLE "ClassGroup" ADD COLUMN IF NOT EXISTS "billing" TEXT NOT NULL DEFAULT 'coach';

ALTER TABLE "ClassStudent" ADD COLUMN IF NOT EXISTS "planMonths" INTEGER;
ALTER TABLE "ClassStudent" ADD COLUMN IF NOT EXISTS "priceCents" INTEGER;
ALTER TABLE "ClassStudent" ADD COLUMN IF NOT EXISTS "paymentMethod" TEXT;
ALTER TABLE "ClassStudent" ADD COLUMN IF NOT EXISTS "dueDay" INTEGER;
ALTER TABLE "ClassStudent" ADD COLUMN IF NOT EXISTS "nextDueDate" TEXT;
ALTER TABLE "ClassStudent" ADD COLUMN IF NOT EXISTS "active" BOOLEAN NOT NULL DEFAULT true;
ALTER TABLE "ClassStudent" ADD COLUMN IF NOT EXISTS "endedOn" TEXT;

CREATE TABLE IF NOT EXISTS "ClassPayment" (
  "id" TEXT NOT NULL,
  "venueId" TEXT NOT NULL,
  "studentId" TEXT NOT NULL,
  "paidOn" TEXT NOT NULL,
  "amountCents" INTEGER NOT NULL,
  "method" TEXT NOT NULL,
  "periodStart" TEXT NOT NULL,
  "periodEnd" TEXT NOT NULL,
  "partial" BOOLEAN NOT NULL DEFAULT false,
  "createdById" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "voidedAt" TIMESTAMP(3),
  CONSTRAINT "ClassPayment_pkey" PRIMARY KEY ("id")
);

CREATE INDEX IF NOT EXISTS "ClassPayment_studentId_createdAt_idx" ON "ClassPayment"("studentId", "createdAt");
CREATE INDEX IF NOT EXISTS "ClassPayment_venueId_paidOn_idx" ON "ClassPayment"("venueId", "paidOn");

DO $$ BEGIN
  ALTER TABLE "ClassPayment" ADD CONSTRAINT "ClassPayment_venueId_fkey"
    FOREIGN KEY ("venueId") REFERENCES "Venue"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  ALTER TABLE "ClassPayment" ADD CONSTRAINT "ClassPayment_studentId_fkey"
    FOREIGN KEY ("studentId") REFERENCES "ClassStudent"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  ALTER TABLE "ClassPayment" ADD CONSTRAINT "ClassPayment_createdById_fkey"
    FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
