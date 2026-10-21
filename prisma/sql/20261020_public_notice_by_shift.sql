-- Antecedência mínima da reserva pelo link por turno (aditivo).
-- Cada coluna nasce com o valor da regra única atual, só na primeira vez.

DO $$ BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_name = 'Venue' AND column_name = 'publicMinNoticeMorningMinutes'
  ) THEN
    ALTER TABLE "Venue" ADD COLUMN "publicMinNoticeMorningMinutes" INTEGER NOT NULL DEFAULT 30;
    UPDATE "Venue" SET "publicMinNoticeMorningMinutes" = "publicMinNoticeMinutes";
  END IF;
END $$;

DO $$ BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_name = 'Venue' AND column_name = 'publicMinNoticeAfternoonMinutes'
  ) THEN
    ALTER TABLE "Venue" ADD COLUMN "publicMinNoticeAfternoonMinutes" INTEGER NOT NULL DEFAULT 30;
    UPDATE "Venue" SET "publicMinNoticeAfternoonMinutes" = "publicMinNoticeMinutes";
  END IF;
END $$;

DO $$ BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_name = 'Venue' AND column_name = 'publicMinNoticeEveningMinutes'
  ) THEN
    ALTER TABLE "Venue" ADD COLUMN "publicMinNoticeEveningMinutes" INTEGER NOT NULL DEFAULT 30;
    UPDATE "Venue" SET "publicMinNoticeEveningMinutes" = "publicMinNoticeMinutes";
  END IF;
END $$;
