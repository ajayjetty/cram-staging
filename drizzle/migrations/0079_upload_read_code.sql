-- THE PROGRAM THAT READ A FILE IS KEPT ON ITS UPLOAD (10-20, the owner's scope: one reader for every upload kind; the program that
-- worked is kept and run again for the next file of the same kind). The Python Claude wrote in its sandbox and ran to write every
-- space of the file, whole, and how many spaces were stored from the read it made. The next file's read is given the programs
-- of files of its kind, and Claude runs one of them by its upload id instead of writing a new one.
--   1. "businessDocuments"."readCode": the program's text, whole (text, no length limit).
--   2. "businessDocuments"."readCodeSpaces": how many spaces were stored from the read that program made.
-- Additive only: two nullable columns added; nothing is dropped, renamed, deleted or rewritten; every row keeps every value.
-- Safe to run twice (IF NOT EXISTS). The same two columns as 0072 on branch read-ways-1020 (never run there), numbered next.
-- Run: npx tsx scripts/db-migrate.ts --only 0079_upload_read_code
ALTER TABLE "businessDocuments" ADD COLUMN IF NOT EXISTS "readCode" text;
--> statement-breakpoint
ALTER TABLE "businessDocuments" ADD COLUMN IF NOT EXISTS "readCodeSpaces" integer;
