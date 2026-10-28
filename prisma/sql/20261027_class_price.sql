-- Valor por hora da turma (centavos); null = a combinar.
ALTER TABLE "ClassGroup" ADD COLUMN IF NOT EXISTS "hourlyPriceCents" INTEGER;
