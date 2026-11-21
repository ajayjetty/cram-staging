-- When a form's blanks were checked at upload (Improvement 162, the form check at upload). The owner runs it:
--   npx tsx scripts/db-migrate.ts
--
-- One new column on documentTemplates, a time that may be empty, empty on every form until one is checked.
-- NOTHING IS CHANGED OR TAKEN AWAY, and the statement can be run again without harm. THE CODE NEEDS IT FIRST:
-- every read of his forms selects it.

ALTER TABLE "documentTemplates" ADD COLUMN IF NOT EXISTS "checkedAt" timestamp with time zone;
