-- "Recebi o pagamento" na Agenda: quem confirmou e desde quando a arena usa o controle.
-- Marcações antes de paymentTrackingSince contam como pagas (como o Desempenho já supunha).
ALTER TABLE "Booking" ADD COLUMN IF NOT EXISTS "paidById" TEXT;
ALTER TABLE "Venue" ADD COLUMN IF NOT EXISTS "paymentTrackingSince" TEXT NOT NULL
  DEFAULT to_char((now() AT TIME ZONE 'America/Sao_Paulo'), 'YYYY-MM-DD');

DO $$ BEGIN
  ALTER TABLE "Booking" ADD CONSTRAINT "Booking_paidById_fkey"
    FOREIGN KEY ("paidById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;
