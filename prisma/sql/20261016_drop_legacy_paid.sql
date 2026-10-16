-- Coluna booleana legada substituída por paymentMethod.
-- No Neon: paid=true em 0 linhas; a fonte de verdade já é paymentMethod.

ALTER TABLE "Booking" DROP COLUMN IF EXISTS "paid";
ALTER TABLE "WeeklySeries" DROP COLUMN IF EXISTS "paid";
