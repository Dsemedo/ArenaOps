-- Cadastro de clientes por arena, identificado pelo telefone. Aditivo: nome e telefone continuam
-- gravados em cada reserva/mensalista/aluno/comanda; aqui só entra o vínculo customerId.
-- Pode rodar de novo: não duplica clientes, não muda o "generic" já gravado e só preenche vínculos vazios.

CREATE TABLE IF NOT EXISTS "Customer" (
  "id" TEXT NOT NULL,
  "venueId" TEXT NOT NULL,
  "phone" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "generic" BOOLEAN NOT NULL DEFAULT false,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "Customer_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "Customer_venueId_phone_key" ON "Customer"("venueId", "phone");
DO $$ BEGIN
  ALTER TABLE "Customer" ADD CONSTRAINT "Customer_venueId_fkey"
    FOREIGN KEY ("venueId") REFERENCES "Venue"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

ALTER TABLE "Booking" ADD COLUMN IF NOT EXISTS "customerId" TEXT;
ALTER TABLE "WeeklySeries" ADD COLUMN IF NOT EXISTS "customerId" TEXT;
ALTER TABLE "ClassStudent" ADD COLUMN IF NOT EXISTS "customerId" TEXT;
ALTER TABLE "Comanda" ADD COLUMN IF NOT EXISTS "customerId" TEXT;

CREATE INDEX IF NOT EXISTS "Booking_customerId_idx" ON "Booking"("customerId");
CREATE INDEX IF NOT EXISTS "WeeklySeries_customerId_idx" ON "WeeklySeries"("customerId");
CREATE INDEX IF NOT EXISTS "ClassStudent_customerId_idx" ON "ClassStudent"("customerId");
CREATE INDEX IF NOT EXISTS "Comanda_customerId_idx" ON "Comanda"("customerId");

DO $$ BEGIN
  ALTER TABLE "Booking" ADD CONSTRAINT "Booking_customerId_fkey"
    FOREIGN KEY ("customerId") REFERENCES "Customer"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  ALTER TABLE "WeeklySeries" ADD CONSTRAINT "WeeklySeries_customerId_fkey"
    FOREIGN KEY ("customerId") REFERENCES "Customer"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  ALTER TABLE "ClassStudent" ADD CONSTRAINT "ClassStudent_customerId_fkey"
    FOREIGN KEY ("customerId") REFERENCES "Customer"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  ALTER TABLE "Comanda" ADD CONSTRAINT "Comanda_customerId_fkey"
    FOREIGN KEY ("customerId") REFERENCES "Customer"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- Mesma regra de normalizePhone em src/lib/customers.ts: só dígitos, tira o 55 do país
-- (12 ou 13 dígitos) e zeros à esquerda; vale com 10 ou 11 dígitos, senão null.
CREATE OR REPLACE FUNCTION pg_temp.phone_key(raw TEXT) RETURNS TEXT LANGUAGE sql IMMUTABLE AS $$
  SELECT CASE WHEN length(k) IN (10, 11) THEN k END
  FROM (
    SELECT ltrim(CASE WHEN length(d) IN (12, 13) AND left(d, 2) = '55' THEN substr(d, 3) ELSE d END, '0') AS k
    FROM (SELECT regexp_replace(coalesce(raw, ''), '\D', '', 'g') AS d) digits
  ) normalized
$$;

-- Primeiro nome sem maiúsculas e acentos (como firstName em src/lib/customer-link.ts):
-- "Ana" e "Ana Souza" contam como um nome só.
CREATE OR REPLACE FUNCTION pg_temp.name_key(raw TEXT) RETURNS TEXT LANGUAGE sql IMMUTABLE AS $$
  SELECT split_part(
    translate(lower(trim(coalesce(raw, ''))), 'áàâãäéèêëíìîïóòôõöúùûüçñ', 'aaaaaeeeeiiiiooooouuuucn'),
    ' ', 1)
$$;

-- Uma linha por aparição da pessoa na arena.
-- Genérico: 3 ou mais primeiros nomes diferentes digitados no painel com o mesmo telefone, ou o
-- telefone da própria arena. A reserva pelo link não conta: lá qualquer um digita qualquer telefone.
WITH customer_source AS (
SELECT f."venueId" AS venue_id, pg_temp.phone_key(b."customerPhone") AS phone,
       b."responsibleName" AS raw_name, b.date AS seen, b.source = 'panel' AS from_panel
FROM "Booking" b JOIN "Field" f ON f.id = b."fieldId"
WHERE b.recurrence IN ('none', 'weekly') AND b."eventId" IS NULL
UNION ALL
SELECT f."venueId", pg_temp.phone_key(s."customerPhone"), s."responsibleName", s."startDate", true
FROM "WeeklySeries" s JOIN "Field" f ON f.id = s."fieldId"
UNION ALL
SELECT g."venueId", pg_temp.phone_key(st.phone), st.name, to_char(st."createdAt", 'YYYY-MM-DD'), true
FROM "ClassStudent" st JOIN "ClassGroup" g ON g.id = st."classId"
WHERE g.billing = 'venue'
UNION ALL
SELECT c."venueId", pg_temp.phone_key(c."customerPhone"), c."customerName", to_char(c."createdAt", 'YYYY-MM-DD'), true
FROM "Comanda" c
WHERE c."bookingId" IS NULL AND c."eventId" IS NULL
)
INSERT INTO "Customer" ("id", "venueId", "phone", "name", "generic")
SELECT gen_random_uuid()::text,
       src.venue_id,
       src.phone,
       (array_agg(regexp_replace(trim(src.raw_name), '\s+', ' ', 'g') ORDER BY src.seen DESC))[1],
       count(DISTINCT pg_temp.name_key(src.raw_name)) FILTER (WHERE src.from_panel) >= 3
         OR coalesce(bool_or(pg_temp.phone_key(v.phone) = src.phone), false)
FROM customer_source src
JOIN "Venue" v ON v.id = src.venue_id
WHERE src.phone IS NOT NULL AND pg_temp.name_key(src.raw_name) <> ''
GROUP BY src.venue_id, src.phone
ON CONFLICT ("venueId", "phone") DO NOTHING;

UPDATE "Booking" b SET "customerId" = c.id
FROM "Field" f, "Customer" c
WHERE f.id = b."fieldId" AND c."venueId" = f."venueId" AND NOT c.generic
  AND b."customerId" IS NULL AND b.recurrence IN ('none', 'weekly') AND b."eventId" IS NULL
  AND c.phone = pg_temp.phone_key(b."customerPhone");

UPDATE "WeeklySeries" s SET "customerId" = c.id
FROM "Field" f, "Customer" c
WHERE f.id = s."fieldId" AND c."venueId" = f."venueId" AND NOT c.generic
  AND s."customerId" IS NULL
  AND c.phone = pg_temp.phone_key(s."customerPhone");

UPDATE "ClassStudent" st SET "customerId" = c.id
FROM "ClassGroup" g, "Customer" c
WHERE g.id = st."classId" AND g.billing = 'venue' AND c."venueId" = g."venueId" AND NOT c.generic
  AND st."customerId" IS NULL
  AND c.phone = pg_temp.phone_key(st.phone);

UPDATE "Comanda" cm SET "customerId" = c.id
FROM "Customer" c
WHERE c."venueId" = cm."venueId" AND NOT c.generic
  AND cm."customerId" IS NULL AND cm."bookingId" IS NULL AND cm."eventId" IS NULL
  AND c.phone = pg_temp.phone_key(cm."customerPhone");
