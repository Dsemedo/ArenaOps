-- Day use (aditivo; não apaga dados)

CREATE TABLE IF NOT EXISTS "DayUseSession" (
  "id" TEXT NOT NULL,
  "venueId" TEXT NOT NULL,
  "weekdays" INTEGER[] NOT NULL,
  "startMinute" INTEGER NOT NULL,
  "endMinute" INTEGER NOT NULL,
  "sandSport" TEXT,
  "visitorPriceCents" INTEGER NOT NULL,
  "studentPriceCents" INTEGER NOT NULL,
  "active" BOOLEAN NOT NULL DEFAULT true,
  "startDate" TEXT NOT NULL,
  "endDate" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "DayUseSession_pkey" PRIMARY KEY ("id")
);

CREATE INDEX IF NOT EXISTS "DayUseSession_venueId_active_idx"
  ON "DayUseSession"("venueId", "active");

DO $$ BEGIN
  ALTER TABLE "DayUseSession"
    ADD CONSTRAINT "DayUseSession_venueId_fkey"
    FOREIGN KEY ("venueId") REFERENCES "Venue"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

CREATE TABLE IF NOT EXISTS "DayUseSessionField" (
  "sessionId" TEXT NOT NULL,
  "fieldId" TEXT NOT NULL,
  CONSTRAINT "DayUseSessionField_pkey" PRIMARY KEY ("sessionId", "fieldId")
);

CREATE INDEX IF NOT EXISTS "DayUseSessionField_fieldId_idx"
  ON "DayUseSessionField"("fieldId");

DO $$ BEGIN
  ALTER TABLE "DayUseSessionField"
    ADD CONSTRAINT "DayUseSessionField_sessionId_fkey"
    FOREIGN KEY ("sessionId") REFERENCES "DayUseSession"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
  ALTER TABLE "DayUseSessionField"
    ADD CONSTRAINT "DayUseSessionField_fieldId_fkey"
    FOREIGN KEY ("fieldId") REFERENCES "Field"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

CREATE TABLE IF NOT EXISTS "DayUseCheckIn" (
  "id" TEXT NOT NULL,
  "venueId" TEXT NOT NULL,
  "sessionId" TEXT NOT NULL,
  "date" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "phone" TEXT,
  "kind" TEXT NOT NULL,
  "amountCents" INTEGER NOT NULL,
  "paymentMethod" TEXT,
  "createdById" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "voidedAt" TIMESTAMP(3),
  CONSTRAINT "DayUseCheckIn_pkey" PRIMARY KEY ("id")
);

CREATE INDEX IF NOT EXISTS "DayUseCheckIn_sessionId_date_idx"
  ON "DayUseCheckIn"("sessionId", "date");

CREATE INDEX IF NOT EXISTS "DayUseCheckIn_venueId_date_idx"
  ON "DayUseCheckIn"("venueId", "date");

DO $$ BEGIN
  ALTER TABLE "DayUseCheckIn"
    ADD CONSTRAINT "DayUseCheckIn_venueId_fkey"
    FOREIGN KEY ("venueId") REFERENCES "Venue"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
  ALTER TABLE "DayUseCheckIn"
    ADD CONSTRAINT "DayUseCheckIn_sessionId_fkey"
    FOREIGN KEY ("sessionId") REFERENCES "DayUseSession"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
  ALTER TABLE "DayUseCheckIn"
    ADD CONSTRAINT "DayUseCheckIn_createdById_fkey"
    FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

ALTER TABLE "Booking" ADD COLUMN IF NOT EXISTS "dayUseSessionId" TEXT;

CREATE INDEX IF NOT EXISTS "Booking_dayUseSessionId_idx" ON "Booking"("dayUseSessionId");

CREATE UNIQUE INDEX IF NOT EXISTS "Booking_dayUseSessionId_fieldId_date_key"
  ON "Booking"("dayUseSessionId", "fieldId", "date");

DO $$ BEGIN
  ALTER TABLE "Booking"
    ADD CONSTRAINT "Booking_dayUseSessionId_fkey"
    FOREIGN KEY ("dayUseSessionId") REFERENCES "DayUseSession"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;
