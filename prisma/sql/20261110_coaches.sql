-- Professores cadastrados por arena. Aditivo e idempotente: as turmas continuam com o nome e o
-- telefone copiados; os professores nascem dos nomes que já estão nas turmas.
CREATE TABLE IF NOT EXISTS "Coach" (
  "id" TEXT NOT NULL,
  "venueId" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "phone" TEXT,
  "active" BOOLEAN NOT NULL DEFAULT true,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "Coach_pkey" PRIMARY KEY ("id")
);

CREATE INDEX IF NOT EXISTS "Coach_venueId_active_idx" ON "Coach"("venueId", "active");
CREATE UNIQUE INDEX IF NOT EXISTS "Coach_venueId_name_key" ON "Coach"("venueId", lower("name"));

DO $$ BEGIN
  ALTER TABLE "Coach" ADD CONSTRAINT "Coach_venueId_fkey"
    FOREIGN KEY ("venueId") REFERENCES "Venue"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

ALTER TABLE "ClassGroup" ADD COLUMN IF NOT EXISTS "coachId" TEXT;
CREATE INDEX IF NOT EXISTS "ClassGroup_coachId_idx" ON "ClassGroup"("coachId");

DO $$ BEGIN
  ALTER TABLE "ClassGroup" ADD CONSTRAINT "ClassGroup_coachId_fkey"
    FOREIGN KEY ("coachId") REFERENCES "Coach"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- Um professor por nome (sem diferenciar maiúsculas e espaços), com o telefone de uma das turmas dele.
INSERT INTO "Coach" ("id", "venueId", "name", "phone")
SELECT DISTINCT ON (g."venueId", lower(regexp_replace(btrim(g."coachName"), '\s+', ' ', 'g')))
  gen_random_uuid()::text,
  g."venueId",
  regexp_replace(btrim(g."coachName"), '\s+', ' ', 'g'),
  NULLIF(btrim(g."coachPhone"), '')
FROM "ClassGroup" g
WHERE g."coachId" IS NULL AND btrim(COALESCE(g."coachName", '')) <> ''
ORDER BY g."venueId", lower(regexp_replace(btrim(g."coachName"), '\s+', ' ', 'g')), g."active" DESC,
  (NULLIF(btrim(g."coachPhone"), '') IS NULL), g."createdAt" DESC
ON CONFLICT DO NOTHING;

UPDATE "ClassGroup" g
SET "coachId" = c."id"
FROM "Coach" c
WHERE g."coachId" IS NULL
  AND c."venueId" = g."venueId"
  AND lower(c."name") = lower(regexp_replace(btrim(g."coachName"), '\s+', ' ', 'g'));
