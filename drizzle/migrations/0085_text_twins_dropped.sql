-- DESTRUCTIVE, THE OWNER'S YES (10-21: "the fix is to remove them so the typed column is the only place a value lives. Do that
-- then."): the last five text copies of a typed value (the audit of 10-21, scripts/check-typed-twins.mjs) leave their tables.
-- The code that reads and writes only the typed columns is in before this runs.
--   tenancyRenewals: "newEnd" and "newRent" (newEndOn, a date, and newRentMonthly, a number, are the one place each lives)
--   savedBusinesses: "rating" and "distanceMiles" (ratingValue and distanceMilesValue since 0056)
--   channelSignals:  "day" and its unique index (dayOn and its own unique index since 0056)
--   1. BACKUP FIRST, IN THE DATABASE: each table's text copies are copied, with the row's id, its business and the moment,
--      into "textTwinBackup0085_<table>". Moved, never deleted (rule 5); nothing reads them.
--   2. The columns dropped.
-- Safe to run twice: each copy is made only while its columns are there, and each column is dropped only if it exists.
-- Run by the owner: npx tsx scripts/db-migrate.ts --only 0085_text_twins_dropped
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = current_schema() AND table_name = 'tenancyRenewals' AND column_name = 'newEnd') THEN
    EXECUTE 'CREATE TABLE IF NOT EXISTS "textTwinBackup0085_tenancyRenewals" AS SELECT "id", "businessId", "newEnd", "newRent", now() AS "copiedAt" FROM "tenancyRenewals" WHERE "newEnd" IS NOT NULL OR "newRent" IS NOT NULL';
  END IF;
  IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = current_schema() AND table_name = 'savedBusinesses' AND column_name = 'rating') THEN
    EXECUTE 'CREATE TABLE IF NOT EXISTS "textTwinBackup0085_savedBusinesses" AS SELECT "id", "businessId", "rating", "distanceMiles", now() AS "copiedAt" FROM "savedBusinesses" WHERE "rating" IS NOT NULL OR "distanceMiles" IS NOT NULL';
  END IF;
  IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = current_schema() AND table_name = 'channelSignals' AND column_name = 'day') THEN
    EXECUTE 'CREATE TABLE IF NOT EXISTS "textTwinBackup0085_channelSignals" AS SELECT "id", "businessId", "day", now() AS "copiedAt" FROM "channelSignals" WHERE "day" IS NOT NULL';
  END IF;
END $$;
--> statement-breakpoint
ALTER TABLE "tenancyRenewals" DROP COLUMN IF EXISTS "newEnd";
--> statement-breakpoint
ALTER TABLE "tenancyRenewals" DROP COLUMN IF EXISTS "newRent";
--> statement-breakpoint
ALTER TABLE "savedBusinesses" DROP COLUMN IF EXISTS "rating";
--> statement-breakpoint
ALTER TABLE "savedBusinesses" DROP COLUMN IF EXISTS "distanceMiles";
--> statement-breakpoint
DROP INDEX IF EXISTS "channelSignals_biz_channel_metric_day_uq";
--> statement-breakpoint
ALTER TABLE "channelSignals" DROP COLUMN IF EXISTS "day";
