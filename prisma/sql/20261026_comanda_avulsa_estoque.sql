-- Estoque dos itens à venda (null = não controla) e comanda avulsa (sem reserva).
ALTER TABLE "SaleItem" ADD COLUMN IF NOT EXISTS "stock" INTEGER;

ALTER TABLE "Comanda" ADD COLUMN IF NOT EXISTS "customerName" TEXT;
ALTER TABLE "Comanda" ADD COLUMN IF NOT EXISTS "customerPhone" TEXT;
CREATE INDEX IF NOT EXISTS "Comanda_venueId_closedAt_idx" ON "Comanda"("venueId", "closedAt");

-- Linha que já saiu do estoque no fechamento; reabrir a comanda devolve.
ALTER TABLE "ComandaItem" ADD COLUMN IF NOT EXISTS "stockDeducted" BOOLEAN NOT NULL DEFAULT false;
