-- What each file is, as Claude names it (the owner, 10-05: no file-kind rules in code). The owner runs it:
--   npx tsx scripts/db-migrate.ts
--
-- One new column on businessDocuments, null until Claude names the file. NOTHING IS CHANGED OR TAKEN
-- AWAY: no existing row changes, and the statement can be run again without harm. THE CODE NEEDS IT
-- FIRST: every read of businessDocuments selects it, so this runs before the code that uses it goes live.

ALTER TABLE "businessDocuments" ADD COLUMN IF NOT EXISTS "kind" varchar(48);
