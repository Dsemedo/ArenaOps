-- Usuário do painel que marcou a reserva / cadastrou o mensalista (null = sem essa informação).
ALTER TABLE "Booking" ADD COLUMN IF NOT EXISTS "createdById" TEXT;
ALTER TABLE "WeeklySeries" ADD COLUMN IF NOT EXISTS "createdById" TEXT;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'Booking_createdById_fkey') THEN
    ALTER TABLE "Booking"
      ADD CONSTRAINT "Booking_createdById_fkey"
      FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'WeeklySeries_createdById_fkey') THEN
    ALTER TABLE "WeeklySeries"
      ADD CONSTRAINT "WeeklySeries_createdById_fkey"
      FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;
END $$;
