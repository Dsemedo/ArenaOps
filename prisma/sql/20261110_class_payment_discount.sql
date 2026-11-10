-- Desconto dado pelo dono no pagamento da mensalidade (ex.: aula cancelada por chuva). Aditivo; 0 = como antes.
ALTER TABLE "ClassPayment" ADD COLUMN IF NOT EXISTS "discountCents" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "ClassPayment" ADD COLUMN IF NOT EXISTS "discountReason" TEXT;
