-- THE CHAT THAT ASKED FOR THE WORK, TYPED (tracker 21-25 T5, L117): a job's conversation is its row's own column, set when the job is
-- made, and a file's is the chat it was sent in; never the conversation in scope when the work ends. Additive (rule 18).
-- Backfill: each job's own kept conversation (its JSON result's "thread"), the same number (0 included: a turn's "not known yet" stays
-- none), so every chat's panel, queue and job reads as before. No upload kept its chat: they stay none, read as before.
-- Numbered at merge, after the branches before it. Run by the owner: npx tsx scripts/db-migrate.ts --only 0233_job_thread
ALTER TABLE "jobs" ADD COLUMN IF NOT EXISTS "threadId" integer;
ALTER TABLE "businessDocuments" ADD COLUMN IF NOT EXISTS "threadId" integer;
UPDATE "jobs" SET "threadId" = ("result"->>'thread')::int
  WHERE "threadId" IS NULL AND jsonb_typeof("result"->'thread') = 'number';
CREATE INDEX IF NOT EXISTS "jobs_business_thread_idx" ON "jobs" ("businessId", "threadId");
