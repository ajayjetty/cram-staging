-- WHAT A DOCUMENT JOB IS MAKING A DOCUMENT FOR, TYPED (plan 11-03, item 2.7 G1; DECISIONS 1x): the deal or the client search a job that makes
-- a document works on, and the kind of tool it is (its capability's name), written when the job starts (server/jobs.ts runInBackground), so a
-- send asked while it runs is kept on it and held when the document is made, never sent with an earlier document. Additive and shape only:
-- three nullable columns, no row changed, no backfill (no data repair): a job kept before 0225 has no target and keeps no later send. Safe to
-- run twice. Run BEFORE the code.
-- Run by the owner: npx tsx scripts/db-migrate.ts --only 0227_job_document_target
ALTER TABLE "jobs" ADD COLUMN IF NOT EXISTS "dealId" integer;
ALTER TABLE "jobs" ADD COLUMN IF NOT EXISTS "searchId" integer;
ALTER TABLE "jobs" ADD COLUMN IF NOT EXISTS "documentJob" varchar(40);
