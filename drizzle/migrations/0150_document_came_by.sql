-- A DOCUMENT SENT IN CHAT IS FILED IN THE LIBRARY, NOT KNOWLEDGE (the owner, 10-23, D8; the same rule as a chat picture, L112).
--  - "businessDocuments"."uploadedVia" (varchar): how the file came: chat (sent with one of his messages), web (dropped on a screen),
--    app (the phone's screens). None: stored before 0150; read as before (on the Knowledge shelf).
--  - "notes"."documentId" (integer): the document a knowledge entry keeps (the knowledge tool's keep, on his word). A chat document
--    is on the Knowledge shelf only while an active entry keeps it.
-- Additive: two empty columns; nothing moved or dropped; no data changed. Safe to run twice. Run BEFORE the code that reads it.
-- Run by the owner: npx tsx scripts/db-migrate.ts --only 0150_document_came_by
ALTER TABLE "businessDocuments" ADD COLUMN IF NOT EXISTS "uploadedVia" varchar(12);
--> statement-breakpoint
ALTER TABLE "notes" ADD COLUMN IF NOT EXISTS "documentId" integer;
--> statement-breakpoint
COMMENT ON COLUMN "businessDocuments"."uploadedVia" IS 'How the file came: chat, web or app (D8, 0150); none: stored before 0150, read as before.';
--> statement-breakpoint
COMMENT ON COLUMN "notes"."documentId" IS 'The document this knowledge entry keeps, on his word (D8, 0150).';
