-- A DEAL'S ONE STAGE, STEP 1 OF 2 (L29, the owner's design 10-22; shared/dealStage.ts): the two columns the code reads, filled.
--   1. deals."stageBefore0119": the stage as stored before step 2, kept once, as history (never read for the stage).
--   2. deals."archivedAt": the archived mark. A deal archived before (outcome "withdrawn") is marked at its closing day, else its
--      last change; its outcome is left as it is (read as archived, never written again).
-- Additive: two new columns and their fill; the stage is not touched (step 2, 0120, sets it, after the code that reads it is live).
-- Run BEFORE the code. Safe to run twice.
-- Run by the owner: npx tsx scripts/db-migrate.ts --only 0119_deal_one_stage
ALTER TABLE "deals" ADD COLUMN IF NOT EXISTS "stageBefore0119" varchar(20);
--> statement-breakpoint
ALTER TABLE "deals" ADD COLUMN IF NOT EXISTS "archivedAt" timestamp with time zone;
--> statement-breakpoint
UPDATE "deals" SET "stageBefore0119" = "stage" WHERE "stageBefore0119" IS NULL;
--> statement-breakpoint
UPDATE "deals" SET "archivedAt" = coalesce("closedAt", "updatedAt") WHERE "outcome" = 'withdrawn' AND "archivedAt" IS NULL;
