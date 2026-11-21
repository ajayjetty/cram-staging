-- A duplicate task folded into the one that stays (the realtor's #3551: "consolidate duplicate tasks ... preserving
-- their history. Do not mark unfinished work completed"). A new status, never done, never deleted; no list or count shows
-- it (server/records/horizontal.ts, task merge). The owner ran it on live on 10-12 ("Done: merged added"):
--   npx tsx scripts/db-migrate.ts
--
-- Adds one value to the task_status type. NOTHING IS CHANGED OR TAKEN AWAY, and the statement can be run again without
-- harm.

ALTER TYPE "task_status" ADD VALUE IF NOT EXISTS 'merged';
