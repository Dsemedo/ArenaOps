-- Fechamento de agenda (aditivo; não apaga dados)

CREATE TABLE IF NOT EXISTS "VenueClosure" (
  "id" TEXT NOT NULL,
  "venueId" TEXT NOT NULL,
  "startDate" TEXT NOT NULL,
  "endDate" TEXT NOT NULL,
  "startMinute" INTEGER,
  "endMinute" INTEGER,
  "fieldIds" TEXT[],
  "reason" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "VenueClosure_pkey" PRIMARY KEY ("id")
);

CREATE INDEX IF NOT EXISTS "VenueClosure_venueId_startDate_endDate_idx"
  ON "VenueClosure"("venueId", "startDate", "endDate");

DO $$ BEGIN
  ALTER TABLE "VenueClosure"
    ADD CONSTRAINT "VenueClosure_venueId_fkey"
    FOREIGN KEY ("venueId") REFERENCES "Venue"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;
