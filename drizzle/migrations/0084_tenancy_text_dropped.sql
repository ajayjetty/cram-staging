-- DESTRUCTIVE, THE OWNER'S YES (10-21: "the fix is to remove them so the typed column is the only place a value lives. Do that
-- then."): the text copies of a tenancy's days and rent leave the tenancies table; leaseStartOn, leaseEndOn (date) and
-- rentMonthly (numeric) are the one place each lives. The code that reads and writes only those is in before this runs.
--   1. BACKUP FIRST, IN THE DATABASE: every tenancy's words for its days and rent are copied, with its id, its business and
--      the moment, into "tenancyTextBackup0084" ("next June" on Wexford Optics #39, "November 1" on Corvo #38). Moved, never
--      deleted (rule 5); nothing reads it.
--   2. The three columns dropped: "leaseStart", "leaseEnd", "rent".
-- Safe to run twice: the copy is made only while the columns are there, and each column is dropped only if it exists.
-- Run by the owner: npx tsx scripts/db-migrate.ts --only 0084_tenancy_text_dropped
DO $$
BEGIN
  -- Only while the columns are there: a second run, after the drop, copies nothing and leaves the first copy as it is.
  IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = current_schema() AND table_name = 'tenancies' AND column_name = 'leaseStart') THEN
    EXECUTE 'CREATE TABLE IF NOT EXISTS "tenancyTextBackup0084" AS SELECT "id", "businessId", "leaseStart", "leaseEnd", "rent", now() AS "copiedAt" FROM "tenancies" WHERE "leaseStart" IS NOT NULL OR "leaseEnd" IS NOT NULL OR "rent" IS NOT NULL';
  END IF;
END $$;
--> statement-breakpoint
ALTER TABLE "tenancies" DROP COLUMN IF EXISTS "leaseStart";
--> statement-breakpoint
ALTER TABLE "tenancies" DROP COLUMN IF EXISTS "leaseEnd";
--> statement-breakpoint
ALTER TABLE "tenancies" DROP COLUMN IF EXISTS "rent";
