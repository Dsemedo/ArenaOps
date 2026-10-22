-- Aba Eventos (aditivo; não apaga dados)

CREATE TABLE IF NOT EXISTS "VenueEvent" (
  "id" TEXT NOT NULL,
  "venueId" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "responsibleName" TEXT NOT NULL,
  "customerPhone" TEXT NOT NULL,
  "date" TEXT NOT NULL,
  "startMinute" INTEGER NOT NULL,
  "endMinute" INTEGER NOT NULL,
  "priceCents" INTEGER,
  "paymentMethod" TEXT NOT NULL DEFAULT 'unpaid',
  "notes" TEXT,
  "status" TEXT NOT NULL DEFAULT 'confirmed',
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "VenueEvent_pkey" PRIMARY KEY ("id")
);

CREATE INDEX IF NOT EXISTS "VenueEvent_venueId_date_idx" ON "VenueEvent"("venueId", "date");

DO $$ BEGIN
  ALTER TABLE "VenueEvent"
    ADD CONSTRAINT "VenueEvent_venueId_fkey"
    FOREIGN KEY ("venueId") REFERENCES "Venue"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

ALTER TABLE "Booking" ADD COLUMN IF NOT EXISTS "eventId" TEXT;

CREATE INDEX IF NOT EXISTS "Booking_eventId_idx" ON "Booking"("eventId");

DO $$ BEGIN
  ALTER TABLE "Booking"
    ADD CONSTRAINT "Booking_eventId_fkey"
    FOREIGN KEY ("eventId") REFERENCES "VenueEvent"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;
