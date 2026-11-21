-- AN ENDED FOLLOW-UP IS NO OPEN ONE (#120, the owner's engineer 10-22: a follow-up set up for the wrong party was ended and still
-- listed): followUpRecords."endedAt", when it was ended. Ending one marks this moment (op stop); the record stays, out of the
-- follow-ups listed unless closed ones are asked for. Its place on his list (its task) ends with it, as before.
--   Backfill: a follow-up whose task is done is marked ended at the moment its task was completed (its completedAt, else its last
--   change), only where the column is empty. Nothing is deleted.
-- Additive: one new column and a fill of it. Safe to run twice. Run BEFORE the code that reads it.
-- Run by the owner: npx tsx scripts/db-migrate.ts --only 0113_follow_up_ended
ALTER TABLE "followUpRecords" ADD COLUMN IF NOT EXISTS "endedAt" timestamp with time zone;
--> statement-breakpoint
UPDATE "followUpRecords" f SET "endedAt" = coalesce(t."completedAt", t."updatedAt")
  FROM "tasks" t
  WHERE t."id" = f."taskId" AND t."businessId" = f."businessId" AND t."status" = 'done' AND f."endedAt" IS NULL;
