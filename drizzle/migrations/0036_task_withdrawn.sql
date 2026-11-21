-- A task withdrawn by his word (the realtor's #3762, the desk, 10-15): it no longer applies. Kept, shown as Withdrawn on
-- Done and the task list, never counted done, never deleted. PARKED until the owner runs it:
--   npx tsx scripts/db-migrate.ts
--
-- Adds one value to the task_status type. NOTHING IS CHANGED OR TAKEN AWAY, and the statement can be run again without harm.

ALTER TYPE "task_status" ADD VALUE IF NOT EXISTS 'withdrawn';
