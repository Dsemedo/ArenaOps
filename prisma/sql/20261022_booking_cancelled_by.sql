-- Quem cancelou a reserva (customer | arena); null = cancelamento anterior a esta coluna.
ALTER TABLE "Booking" ADD COLUMN IF NOT EXISTS "cancelledBy" TEXT;
