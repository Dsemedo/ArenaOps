-- Vagas preenchidas na turma (aditivo)
ALTER TABLE "ClassGroup" ADD COLUMN IF NOT EXISTS "filledSpots" INTEGER NOT NULL DEFAULT 0;
