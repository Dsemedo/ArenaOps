-- Reserva pelo link: horário de início (30 ou 60 min) e duração de 1h30. Padrão = como era antes.
ALTER TABLE "Venue" ADD COLUMN IF NOT EXISTS "publicStartStepMinutes" INTEGER NOT NULL DEFAULT 30;
ALTER TABLE "Venue" ADD COLUMN IF NOT EXISTS "publicHalfHourDurations" BOOLEAN NOT NULL DEFAULT true;
