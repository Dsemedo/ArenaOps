-- Tabela de preços: por campo de futebol e por esporte de areia (null = só o preço por hora do espaço).
ALTER TABLE "Field" ADD COLUMN IF NOT EXISTS "priceTable" JSONB;
ALTER TABLE "Venue" ADD COLUMN IF NOT EXISTS "sandPrices" JSONB;
