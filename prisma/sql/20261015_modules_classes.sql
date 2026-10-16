-- Módulos por arena + Turmas (aditivo; não apaga dados)

CREATE TABLE IF NOT EXISTS "VenueModule" (
  "id" TEXT NOT NULL,
  "venueId" TEXT NOT NULL,
  "moduleId" TEXT NOT NULL,
  "enabled" BOOLEAN NOT NULL DEFAULT true,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "VenueModule_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "VenueModule_venueId_moduleId_key"
  ON "VenueModule"("venueId", "moduleId");

CREATE INDEX IF NOT EXISTS "VenueModule_venueId_idx"
  ON "VenueModule"("venueId");

DO $$ BEGIN
  ALTER TABLE "VenueModule"
    ADD CONSTRAINT "VenueModule_venueId_fkey"
    FOREIGN KEY ("venueId") REFERENCES "Venue"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

CREATE TABLE IF NOT EXISTS "ClassGroup" (
  "id" TEXT NOT NULL,
  "venueId" TEXT NOT NULL,
  "fieldId" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "modality" TEXT NOT NULL,
  "coachName" TEXT,
  "coachPhone" TEXT,
  "capacity" INTEGER,
  "weekdays" INTEGER[],
  "startMinute" INTEGER NOT NULL,
  "endMinute" INTEGER NOT NULL,
  "startDate" TEXT NOT NULL,
  "endDate" TEXT,
  "notes" TEXT,
  "active" BOOLEAN NOT NULL DEFAULT true,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "ClassGroup_pkey" PRIMARY KEY ("id")
);

CREATE INDEX IF NOT EXISTS "ClassGroup_venueId_active_idx"
  ON "ClassGroup"("venueId", "active");

CREATE INDEX IF NOT EXISTS "ClassGroup_fieldId_idx"
  ON "ClassGroup"("fieldId");

DO $$ BEGIN
  ALTER TABLE "ClassGroup"
    ADD CONSTRAINT "ClassGroup_venueId_fkey"
    FOREIGN KEY ("venueId") REFERENCES "Venue"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
  ALTER TABLE "ClassGroup"
    ADD CONSTRAINT "ClassGroup_fieldId_fkey"
    FOREIGN KEY ("fieldId") REFERENCES "Field"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

CREATE TABLE IF NOT EXISTS "ClassStudent" (
  "id" TEXT NOT NULL,
  "classId" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "phone" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "ClassStudent_pkey" PRIMARY KEY ("id")
);

CREATE INDEX IF NOT EXISTS "ClassStudent_classId_idx"
  ON "ClassStudent"("classId");

DO $$ BEGIN
  ALTER TABLE "ClassStudent"
    ADD CONSTRAINT "ClassStudent_classId_fkey"
    FOREIGN KEY ("classId") REFERENCES "ClassGroup"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

ALTER TABLE "Booking" ADD COLUMN IF NOT EXISTS "classId" TEXT;

CREATE UNIQUE INDEX IF NOT EXISTS "Booking_classId_date_key"
  ON "Booking"("classId", "date");

CREATE INDEX IF NOT EXISTS "Booking_classId_idx"
  ON "Booking"("classId");

DO $$ BEGIN
  ALTER TABLE "Booking"
    ADD CONSTRAINT "Booking_classId_fkey"
    FOREIGN KEY ("classId") REFERENCES "ClassGroup"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;
