-- A SEND ASKED WITH A DOCUMENT, KEPT ON THE JOB THAT MAKES IT (FIX3, the desk 10-31: "fill it ... and send it to Daniel" in one message;
-- the fill completes in a job after the turn, so the send was lost). The turn writes who it goes to (a contact by #id) and his own line
-- for the email, as he said it, on the job's row; when the job has made the document, code drafts the email carrying it and holds its
-- send for his yes, and writes here which document it carried, where it stands (held, not_held, refused, no_document) and the waiting
-- item his yes runs (a held step, aiTasks, or a held message's task, tasks). Nothing is ever sent by it. Rule 14: typed columns.
-- Additive: columns only, all nullable, no row changed (a job written before 0217 has no send). Safe to run twice. Run BEFORE the code.
-- Run by the owner: npx tsx scripts/db-migrate.ts --only 0217_job_send_after
ALTER TABLE "jobs" ADD COLUMN IF NOT EXISTS "sendToContactId" integer;
--> statement-breakpoint
ALTER TABLE "jobs" ADD COLUMN IF NOT EXISTS "sendNote" text;
--> statement-breakpoint
ALTER TABLE "jobs" ADD COLUMN IF NOT EXISTS "sendDocumentId" integer;
--> statement-breakpoint
ALTER TABLE "jobs" ADD COLUMN IF NOT EXISTS "sendStatus" varchar(12);
--> statement-breakpoint
ALTER TABLE "jobs" ADD COLUMN IF NOT EXISTS "sendHeldStepId" integer;
--> statement-breakpoint
ALTER TABLE "jobs" ADD COLUMN IF NOT EXISTS "sendHeldTaskId" integer;
--> statement-breakpoint
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'jobs_send_status_known') THEN
    ALTER TABLE "jobs" ADD CONSTRAINT "jobs_send_status_known" CHECK ("sendStatus" IS NULL OR "sendStatus" IN ('waiting', 'held', 'not_held', 'refused', 'no_document'));
  END IF;
END $$;
