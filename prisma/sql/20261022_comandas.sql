-- Módulo Comandas (aditivo; não apaga dados)

CREATE TABLE IF NOT EXISTS "SaleItem" (
  "id" TEXT NOT NULL,
  "venueId" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "priceCents" INTEGER NOT NULL,
  "category" TEXT NOT NULL DEFAULT 'outro',
  "active" BOOLEAN NOT NULL DEFAULT true,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "SaleItem_pkey" PRIMARY KEY ("id")
);
CREATE INDEX IF NOT EXISTS "SaleItem_venueId_idx" ON "SaleItem"("venueId");
DO $$ BEGIN
  ALTER TABLE "SaleItem" ADD CONSTRAINT "SaleItem_venueId_fkey"
    FOREIGN KEY ("venueId") REFERENCES "Venue"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

CREATE TABLE IF NOT EXISTS "Comanda" (
  "id" TEXT NOT NULL,
  "venueId" TEXT NOT NULL,
  "bookingId" TEXT,
  "eventId" TEXT,
  "status" TEXT NOT NULL DEFAULT 'open',
  "paymentMethod" TEXT,
  "closedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "Comanda_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "Comanda_bookingId_key" ON "Comanda"("bookingId");
CREATE UNIQUE INDEX IF NOT EXISTS "Comanda_eventId_key" ON "Comanda"("eventId");
CREATE INDEX IF NOT EXISTS "Comanda_venueId_status_idx" ON "Comanda"("venueId", "status");
DO $$ BEGIN
  ALTER TABLE "Comanda" ADD CONSTRAINT "Comanda_venueId_fkey"
    FOREIGN KEY ("venueId") REFERENCES "Venue"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;
DO $$ BEGIN
  ALTER TABLE "Comanda" ADD CONSTRAINT "Comanda_bookingId_fkey"
    FOREIGN KEY ("bookingId") REFERENCES "Booking"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;
DO $$ BEGIN
  ALTER TABLE "Comanda" ADD CONSTRAINT "Comanda_eventId_fkey"
    FOREIGN KEY ("eventId") REFERENCES "VenueEvent"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

CREATE TABLE IF NOT EXISTS "ComandaItem" (
  "id" TEXT NOT NULL,
  "comandaId" TEXT NOT NULL,
  "saleItemId" TEXT,
  "name" TEXT NOT NULL,
  "unitPriceCents" INTEGER NOT NULL,
  "quantity" INTEGER NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "ComandaItem_pkey" PRIMARY KEY ("id")
);
CREATE INDEX IF NOT EXISTS "ComandaItem_comandaId_idx" ON "ComandaItem"("comandaId");
DO $$ BEGIN
  ALTER TABLE "ComandaItem" ADD CONSTRAINT "ComandaItem_comandaId_fkey"
    FOREIGN KEY ("comandaId") REFERENCES "Comanda"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;
DO $$ BEGIN
  ALTER TABLE "ComandaItem" ADD CONSTRAINT "ComandaItem_saleItemId_fkey"
    FOREIGN KEY ("saleItemId") REFERENCES "SaleItem"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;
