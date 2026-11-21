-- ONE WRITER PER UPLOAD (the owner's yes, 10-21, D2): two typed columns, added; nothing changed or removed.
--   aiTasks."fromUploadId"                 the upload a file's background import held a step from
--   businessDocuments."conversationWroteAt" when a conversation turn of his last wrote with that upload opened
-- Safe to run twice. Run before the code that reads them goes live.
-- Run by the owner: npx tsx scripts/db-migrate.ts --only 0087_one_writer_per_upload
ALTER TABLE "aiTasks" ADD COLUMN IF NOT EXISTS "fromUploadId" integer;
--> statement-breakpoint
ALTER TABLE "businessDocuments" ADD COLUMN IF NOT EXISTS "conversationWroteAt" timestamp with time zone;
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "aiTasks_business_fromUpload_idx" ON "aiTasks" ("businessId", "fromUploadId") WHERE "fromUploadId" IS NOT NULL;
