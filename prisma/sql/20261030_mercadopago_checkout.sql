-- Cobrança no link público: nenhum | Pix estático | Mercado Pago (exclusivos).
-- Token do MP fica criptografado (AES-GCM); hint só para exibir no painel.
ALTER TABLE "Venue" ADD COLUMN IF NOT EXISTS "publicChargeMode" TEXT NOT NULL DEFAULT 'none';
ALTER TABLE "Venue" ADD COLUMN IF NOT EXISTS "mpAccessTokenEnc" TEXT;
ALTER TABLE "Venue" ADD COLUMN IF NOT EXISTS "mpTokenHint" TEXT;

-- Arenas que já tinham Pix cadastrado passam a modo pix_static.
UPDATE "Venue"
SET "publicChargeMode" = 'pix_static'
WHERE "pixKey" IS NOT NULL
  AND "pixKey" <> ''
  AND "publicChargeMode" = 'none';

-- Status de pagamento da reserva (Mercado Pago e futuros PSP).
ALTER TABLE "Booking" ADD COLUMN IF NOT EXISTS "paymentStatus" TEXT NOT NULL DEFAULT 'not_required';
ALTER TABLE "Booking" ADD COLUMN IF NOT EXISTS "mpPreferenceId" TEXT;
ALTER TABLE "Booking" ADD COLUMN IF NOT EXISTS "mpPaymentId" TEXT;
ALTER TABLE "Booking" ADD COLUMN IF NOT EXISTS "paidAt" TIMESTAMP(3);

CREATE INDEX IF NOT EXISTS "Booking_mpPreferenceId_idx" ON "Booking"("mpPreferenceId");
CREATE INDEX IF NOT EXISTS "Booking_mpPaymentId_idx" ON "Booking"("mpPaymentId");
