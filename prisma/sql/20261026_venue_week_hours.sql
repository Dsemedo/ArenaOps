-- Horário de funcionamento por dia da semana (null = todos os dias no horário geral).
ALTER TABLE "Venue" ADD COLUMN IF NOT EXISTS "weekHours" JSONB;
